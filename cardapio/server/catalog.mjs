import {
  z,
  name,
  clean,
  safeImage,
  imageFrameSchema,
  statusSchema,
  stmt,
  all,
  one,
  guard,
  revise,
  audit,
  uid,
  now,
  fail,
  required,
  settings,
  defaults,
} from './common.mjs'
import { bannersOf, campaignLinkSql, campaignLinkArgs } from './home.mjs'

const money = z.number().int().min(0).max(10000000)
const groupSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,30}$/),
  label: name(100),
  min: z.number().int().min(0),
  max: z.number().int().min(1),
  options: z
    .array(z.object({ name: name(90), cents: money }))
    .min(1)
    .max(70),
})
const categorySchema = z.object({
  name: name(100),
  description: clean(1500).default(''),
  icon: clean(60).default(''),
  imageUrl: safeImage.default(''),
  imageFrame: imageFrameSchema.nullable().optional(),
  order: z.number().int().min(0).max(100000).default(0),
  status: statusSchema.default('active'),
})
const productSchema = z
  .object({
    name: name(150),
    category: name(100),
    section: clean(120).nullable().optional(),
    description: clean(2000).default(''),
    ingredients: z.array(name(100)).max(50).default([]),
    variants: z
      .array(z.object({ label: name(80), cents: money }))
      .min(1)
      .max(40),
    groups: z.array(groupSchema).max(12).default([]),
    minQuantity: z.number().int().min(1).max(99).default(1),
    maxQuantity: z.number().int().min(1).max(99).default(99),
    featured: z.number().int().min(0).max(10000).nullable().optional(),
    available: z.boolean().default(true),
    source: clean(180).default('Cadastro da loja'),
    validation: clean(1000).nullable().optional(),
    order: z.number().int().min(0).max(100000).default(0),
    status: statusSchema.default('active'),
    imageUrl: safeImage.default(''),
    imageAlt: clean(260).default(''),
    imageFrames: z.object({
      list: imageFrameSchema.nullable().optional(),
      detail: imageFrameSchema.nullable().optional(),
      gallery: z.record(safeImage.refine(Boolean), imageFrameSchema).refine((frames) => Object.keys(frames).length <= 16).optional(),
    }).strict().nullable().optional(),
    gallery: z.array(safeImage).max(8).default([]),
  })
  .superRefine((p, ctx) => {
    const bad = (s) => ctx.addIssue({ code: 'custom', message: s })
    const duplicates = (arr) => new Set(arr).size !== arr.length
    if (
      p.minQuantity > p.maxQuantity ||
      duplicates(p.variants.map((v) => v.label)) ||
      duplicates(p.groups.map((g) => g.id))
    )
      bad('Revise os limites e os nomes repetidos.')
    for (const g of p.groups)
      if (g.min > g.max || g.max > g.options.length || duplicates(g.options.map((o) => o.name)))
        bad('Revise os limites e valores do grupo ' + g.label + '.')
  })
function readProductFrames(raw) {
  const frames = JSON.parse(raw)
  // Earlier versions allowed smaller zoom values in product frames.
  for (const frame of [frames?.list, frames?.detail, ...Object.values(frames?.gallery ?? {})]) {
    if (frame?.zoom < 50) frame.zoom = 50
  }
  return frames
}

const cached = new WeakMap()
export async function readCatalog(db) {
  const revision = (await one(db, 'SELECT value FROM revision WHERE id=1')).value
  const previous = cached.get(db.cacheKey || db)
  if (previous?.revision === revision) return previous
  const result = await db.batch(
    [
      'SELECT * FROM categories ORDER BY position,name',
      'SELECT * FROM products ORDER BY position,name,id',
      'SELECT * FROM variants ORDER BY productId,position',
      'SELECT * FROM option_groups ORDER BY productId,position',
      'SELECT * FROM option_values ORDER BY productId,groupId,position',
      `SELECT i.*,a.bytes FROM product_images i LEFT JOIN assets a
        ON i.position=0 AND i.url GLOB '/api/media/*' AND a.id=substr(i.url,12)
        ORDER BY i.productId,i.position`,
      'SELECT data FROM settings WHERE id=1',
      'SELECT value FROM revision WHERE id=1',
    ].map((sql) => stmt(db, sql)),
  )
  const [catRows, prodRows, variants, groupRows, options, images, config, revs] = result.map(
    (r) => r.results,
  )
  const categories = catRows.map(({ position, imageFrame, ...row }) => ({
    ...row,
    order: position,
    ...(imageFrame ? { imageFrame: JSON.parse(imageFrame) } : {}),
  }))
  const products = prodRows.map(({ position, imageFrames, ...row }) => ({
    ...row,
    available: !!row.available,
    order: position,
    ingredients: JSON.parse(row.ingredients),
    variants: [],
    groups: [],
    imageUrl: '',
    imageAlt: '',
    gallery: [],
    ...(imageFrames && { imageFrames: readProductFrames(imageFrames) }),
  }))
  const byId = new Map(products.map((p) => [p.id, p])),
    groups = new Map()
  for (const v of variants) byId.get(v.productId).variants.push({ label: v.label, cents: v.cents })
  for (const g of groupRows) {
    const group = { id: g.id, label: g.label, min: g.min, max: g.max, options: [] }
    byId.get(g.productId).groups.push(group)
    groups.set(g.productId + '/' + g.id, group)
  }
  for (const o of options)
    groups.get(o.productId + '/' + o.groupId).options.push({ name: o.name, cents: o.cents })
  for (const im of images) {
    const p = byId.get(im.productId)
    if (im.position === 0) {
      p.imageUrl = im.url
      p.imageAlt = im.alt
      if (im.bytes > 0) p.imageBytes = im.bytes
    } else p.gallery.push(im.url)
  }
  const data = {
    products,
    categories,
    revision: revs[0].value,
    settings: { ...defaults, ...JSON.parse(config[0].data) },
  }
  cached.set(db.cacheKey || db, data)
  return data
}
export async function publicCatalog(db) {
  const data = await readCatalog(db)
  const categories = data.categories.filter((c) => c.status === 'active')
  const enabled = new Set(categories.map((c) => c.id))
  const products = data.products
    .filter((p) => p.status === 'active' && enabled.has(p.category))
    .map(({ validation, source, ...p }) => p)
  const destinations = new Set(products.filter(p=>p.available).map(p=>p.id))
  const banners = bannersOf(data.settings).filter(b=>b.active && destinations.has(b.productId))
  const {
    name,
    about,
    logoUrl,
    receiving,
    message,
    hours,
    tracking,
    publicUrl,
    maxQuantity,
    maxLines,
    maxNote,
    estimatedMinutes,
  } = data.settings
  return {
    products,
    categories,
    banners,
    ...(data.settings.featuredAppearance && { featuredAppearance: data.settings.featuredAppearance }),
    settings: {
      tableOrderingEnabled: data.settings.tableOrderingEnabled,
      name,
      about,
      logoUrl,
      receiving,
      message,
      hours,
      tracking,
      publicUrl,
      maxQuantity,
      maxLines,
      maxNote,
      estimatedMinutes,
    },
    revision: data.revision,
  }
}
export async function saveCategory(db, user, id, input) {
  const old = id ? required((await readCatalog(db)).categories.find((c) => c.id === id)) : null
  const c = categorySchema.parse({ ...old, ...input }),
    key = id || uid(),
    time = now()
  const queries = []
  if (old)
    queries.push(
      guard(
        db,
        'EXISTS(SELECT 1 FROM categories WHERE id=? AND updatedAt=?)',
        key,
        input.updatedAt || old.updatedAt,
      ),
    )
  queries.push(
    stmt(
      db,
      'INSERT INTO categories(id,name,description,icon,imageUrl,imageFrame,position,status,updatedAt) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,icon=excluded.icon,imageUrl=excluded.imageUrl,imageFrame=excluded.imageFrame,position=excluded.position,status=excluded.status,updatedAt=excluded.updatedAt',
      key,
      c.name,
      c.description,
      c.icon,
      c.imageUrl,
      c.imageUrl && c.imageFrame ? JSON.stringify(c.imageFrame) : null,
      c.order,
      c.status,
      time,
    ),
    revise(db),
    audit(db, user, old ? 'category.update' : 'category.create', key),
  )
  await db.batch(queries)
  return { id: key, ...c, updatedAt: time }
}
export function productStatements(db, p, key, slug, time) {
  const query = stmt(
    db,
    'INSERT INTO products(id,slug,name,category,section,description,ingredients,minQuantity,maxQuantity,featured,available,source,validation,position,status,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,category=excluded.category,section=excluded.section,description=excluded.description,ingredients=excluded.ingredients,minQuantity=excluded.minQuantity,maxQuantity=excluded.maxQuantity,featured=excluded.featured,available=excluded.available,source=excluded.source,validation=excluded.validation,position=excluded.position,status=excluded.status,updatedAt=excluded.updatedAt',
    key,
    slug,
    p.name,
    p.category,
    p.section || null,
    p.description,
    JSON.stringify(p.ingredients),
    p.minQuantity,
    p.maxQuantity,
    p.featured ?? null,
    p.available ? 1 : 0,
    p.source,
    p.validation || null,
    p.order,
    p.status,
    time,
  )
  const flat = p.groups.flatMap((g) =>
    g.options.map((o, position) => ({ ...o, groupId: g.id, position })),
  )
  const images = [
    { url: p.imageUrl, alt: p.imageAlt },
    ...p.gallery.map((url) => ({ url, alt: p.imageAlt })),
  ]
  return [
    query,
    ...['variants', 'option_groups', 'product_images'].map((t) =>
      stmt(db, 'DELETE FROM ' + t + ' WHERE productId=?', key),
    ),
    stmt(
      db,
      "INSERT INTO variants SELECT ?,json_extract(value,'$.label'),json_extract(value,'$.cents'),CAST(key AS INTEGER) FROM json_each(?)",
      key,
      JSON.stringify(p.variants),
    ),
    stmt(
      db,
      "INSERT INTO option_groups SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.label'),json_extract(value,'$.min'),json_extract(value,'$.max'),CAST(key AS INTEGER) FROM json_each(?)",
      key,
      JSON.stringify(p.groups),
    ),
    stmt(
      db,
      "INSERT INTO option_values SELECT ?,json_extract(value,'$.groupId'),json_extract(value,'$.name'),json_extract(value,'$.cents'),json_extract(value,'$.position') FROM json_each(?)",
      key,
      JSON.stringify(flat),
    ),
    stmt(
      db,
      "INSERT INTO product_images SELECT ?,CAST(key AS INTEGER),json_extract(value,'$.url'),json_extract(value,'$.alt') FROM json_each(?) WHERE json_extract(value,'$.url')<>''",
      key,
      JSON.stringify(images),
    ),
  ]
}
function updateProductPositions(db, category, ids, time) {
  return stmt(db, `WITH positions AS (
      SELECT value AS id, CAST(key AS INTEGER)+1 AS position FROM json_each(?)
    )
    UPDATE products SET
      position=(SELECT positions.position FROM positions WHERE id=products.id),updatedAt=?
    WHERE category=? AND id IN (SELECT id FROM positions)
      AND position<>(SELECT positions.position FROM positions WHERE id=products.id)`,
    JSON.stringify(ids), time, category)
}

export async function moveProduct(db, user, id, input) {
  const { direction, neighborId } = z.object({
    direction: z.union([z.literal(-1), z.literal(1)]),
    neighborId: name(100),
  }).strict().parse(input)
  const data = await readCatalog(db)
  const product = required(data.products.find((entry) => entry.id === id))
  const ids = data.products.filter((entry) => entry.category === product.category).map((entry) => entry.id)
  const from = ids.indexOf(id)
  const to = from + direction
  if (ids[to] !== neighborId)
    fail(409, 'A ordem nesta categoria mudou. Atualize a lista e tente novamente.', 'CONFLICT')
  ;[ids[from], ids[to]] = [ids[to], ids[from]]
  await db.batch([
    guard(db, '(SELECT value FROM revision WHERE id=1)=?', data.revision),
    updateProductPositions(db, product.category, ids, now()),
    revise(db),
    audit(db, user, 'product.move', id),
  ])
  return { ok: true }
}

export async function saveProduct(db, user, id, input) {
  const data = await readCatalog(db),
    old = id ? required(data.products.find((p) => p.id === id)) : null
  const p = productSchema.parse({ ...old, ...input }),
    key = id || uid(),
    slug = old?.slug || key,
    time = now()
  if (p.imageFrames?.gallery)
    p.imageFrames.gallery = Object.fromEntries(Object.entries(p.imageFrames.gallery)
      .filter(([url]) => url.startsWith('/images/') || p.gallery.includes(url)))
  const category = required(
    data.categories.find((c) => c.id === p.category),
    'Selecione uma categoria existente.',
  )
  if (category.status === 'archived' && p.status === 'active') fail(409, 'A categoria está arquivada.')
  const queries = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM categories WHERE id=? AND (status<>'archived' OR ?<>'active'))",
      p.category,
      p.status,
    ),
  ]
  if (old)
    queries.push(
      guard(
        db,
        'EXISTS(SELECT 1 FROM products WHERE id=? AND updatedAt=?)',
        key,
        input.updatedAt || old.updatedAt,
      ),
    )
  const categoryChanged = old && old.category !== p.category
  const siblings = data.products.filter((entry) => entry.category === p.category && entry.id !== key)
  const desired = input.order ?? (old && !categoryChanged ? old.order : siblings.length + 1)
  p.order = Math.max(1, Math.min(desired, siblings.length + 1))
  const reordered = !old || categoryChanged || p.order !== old.order
  const positions = []
  if (reordered) {
    const ids = siblings.map((entry) => entry.id)
    ids.splice(p.order - 1, 0, key)
    queries.push(guard(db, '(SELECT value FROM revision WHERE id=1)=?', data.revision))
    positions.push(updateProductPositions(db, p.category, ids, time))
    if (categoryChanged) {
      const previousIds = data.products.filter((entry) => entry.category === old.category && entry.id !== key).map((entry) => entry.id)
      positions.push(updateProductPositions(db, old.category, previousIds, time))
    }
  }
  await db.batch([
    ...queries,
    ...productStatements(db, p, key, slug, time),
    ...(p.imageFrames !== undefined ? [
      stmt(db, 'UPDATE products SET imageFrames=? WHERE id=?', p.imageFrames ? JSON.stringify(p.imageFrames) : null, key),
    ] : []),
    ...positions,
    revise(db),
    audit(db, user, old ? 'product.update' : 'product.create', key),
  ])
  return { ...p, id: key, slug, updatedAt: time }
}
export async function categoryDeletion(db, id) {
  return required(await one(db, `SELECT
    (SELECT count(*) FROM products WHERE category=c.id) AS productCount
    FROM categories c WHERE c.id=?`, id), 'Categoria não encontrada.')
}

async function deleteCategory(db, user, id) {
  try {
    await db.batch([
      guard(db, 'EXISTS(SELECT 1 FROM categories WHERE id=?) AND NOT EXISTS(SELECT 1 FROM products WHERE category=?)', id, id),
      stmt(db, 'DELETE FROM categories WHERE id=?', id),
      revise(db),
      audit(db, user, 'categories.delete', id),
    ])
  } catch (error) {
    const { productCount } = await categoryDeletion(db, id)
    if (productCount > 0) {
      fail(409, 'Esta categoria ainda tem produtos vinculados. Realoque ou exclua todos os produtos antes de excluir a categoria.', 'CATEGORY_HAS_PRODUCTS')
    }
    throw error
  }
  return { ok: true }
}

export async function deleteEntry(db, user, kind, id) {
  if (kind === 'categories') return deleteCategory(db, user, id)
  required(await one(db, 'SELECT id FROM products WHERE id=?', id))
  if (
    (await one(db, 'SELECT 1 WHERE EXISTS(SELECT 1 FROM order_items WHERE productId=?) OR ' + campaignLinkSql, id,...campaignLinkArgs(id)))
  ) {
    await db.batch([
      stmt(db, "UPDATE products SET status='archived',updatedAt=? WHERE id=?", now(), id),
      revise(db),
      audit(db, user, 'product.archive', id),
    ])
    return { ok: true, archived: true }
  }
  const data = await readCatalog(db)
  const product = required(data.products.find((entry) => entry.id === id))
  const ids = data.products.filter((entry) =>
    entry.category === product.category && entry.id !== id).map((entry) => entry.id)
  await db.batch([
    guard(db,'NOT EXISTS(SELECT 1 FROM order_items WHERE productId=?) AND NOT '+campaignLinkSql,id,...campaignLinkArgs(id)),
    guard(db, '(SELECT value FROM revision WHERE id=1)=?', data.revision),
    stmt(db, 'DELETE FROM products WHERE id=?', id),
    updateProductPositions(db, product.category, ids, now()),
    revise(db),
    audit(db, user, 'products.delete', id),
  ])
  return { ok: true }
}
