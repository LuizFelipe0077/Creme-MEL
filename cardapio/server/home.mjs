import fallbackBanners from '../src/data/home-banners.json' with { type: 'json' }
import { z, clean, positiveId, safeImage, imageFrameSchema, sortedKeys, digest, one, stmt, audit, now, revise, guard, fail, json, body } from './common.mjs'

const id = z.string().refine(positiveId, 'Identificador inválido.')
const text = (limit) => clean(limit).refine(value => !/[<>]/.test(value), 'Use texto simples.')
const frame = imageFrameSchema.extend({ layout: z.enum(['editorial', 'inset']) })
const banner = z.object({
  id, name: text(100).default(''), title: text(160).default(''), description: text(500).default(''),
  button: text(75).default(''), eyebrow: text(100).default(''),
  image: safeImage.refine(Boolean, 'Selecione uma imagem.'), mobileImage: safeImage.default(''),
  productId: id, active: z.boolean(),
  positionX: z.number().min(0).max(100).default(50), positionY: z.number().min(0).max(100).default(50),
  fit: z.enum(['contain','cover']).default('contain'), layout: z.enum(['editorial','inset']).default('inset'),
  desktopTitle: text(160).optional(), desktopDescription: text(500).optional(),
  frames: z.object({ desktop: frame.optional(), tablet: frame.optional(), mobile: frame.optional() }).strict().optional(),
}).strict()
const unique = values => new Set(values).size === values.length
const bannersSchema = z.object({ banners: z.array(banner).max(40).refine(rows => unique(rows.map(b=>b.id)), 'IDs repetidos.') }).strict()
const featuredAppearance = z.object({ imageUrl: safeImage, imageFrame: imageFrameSchema.nullable() }).strict()
const featuredSchema = z.object({
  ids: z.array(id).max(500).refine(unique,'Produtos repetidos.'),
  appearance: featuredAppearance.optional(),
}).strict()
export const defaultBanners = bannersSchema.parse({banners:fallbackBanners}).banners
export const bannersOf = (config) => config.homeBanners ?? defaultBanners
const jsonBanners = JSON.stringify(defaultBanners)
const editorTag = async (kind, value) => '"' + kind + '-' + await digest(JSON.stringify(sortedKeys(value))) + '"'
const featuredRows = 'SELECT id FROM products WHERE featured>0 ORDER BY featured,position,id'
const featuredJson = 'SELECT json_group_array(id) AS ids FROM (' + featuredRows + ')'
const featuredAppearanceSql = "SELECT json_extract(data,'$.featuredAppearance') AS appearance FROM settings WHERE id=1"
const bannerSql = "SELECT json_extract(data,'$.homeBanners') AS raw FROM settings WHERE id=1"
export const campaignLinkSql = "EXISTS(SELECT 1 FROM json_each(COALESCE((SELECT json_extract(data,'$.homeBanners') FROM settings WHERE id=1),?)) WHERE json_extract(value,'$.productId')=?)"
export const campaignLinkArgs = productId => [jsonBanners,productId]

async function current(db,kind) {
  if(kind==='featured'){
    const {ids, appearance}=await one(db, 'SELECT (' + featuredJson + ') AS ids, (' + featuredAppearanceSql + ') AS appearance')
    return {raw:ids, appearance, value:{ids:JSON.parse(ids), ...(appearance && {appearance: JSON.parse(appearance)})}}
  }
  const {raw}=await one(db,bannerSql)
  return {raw,value:{banners:raw===null?defaultBanners:JSON.parse(raw)}}
}
function references(rows) {
  return [...new Set(rows.flatMap(row=>[row.image,row.mobileImage]).filter(Boolean))]
}
async function validateBundled(env,req,images,previous) {
  const known=new Set(previous)
  const paths=images.filter(s=>s.startsWith('/images/')&&!known.has(s))
  for(const path of paths){
    let exists
    if(env.hasBundledImage)exists=await env.hasBundledImage(path)
    else if(env.ASSETS){
      const res=await env.ASSETS.fetch(new Request(new URL(path,req.url),{method:'HEAD'}))
      exists=res.ok && /^image\/(?:webp|png|jpeg)(?:;|$)/i.test(res.headers.get('content-type')||'')
    }
    if(!exists)fail(422,'A imagem selecionada não está na biblioteca da loja.','IMAGE_NOT_FOUND')
  }
}
async function existingIds(db,table,values) {
  const condition='NOT EXISTS(SELECT value FROM json_each(?) EXCEPT SELECT id FROM '+table+')'
  const ids=JSON.stringify([...new Set(values)])
  if (!(await one(db,'SELECT '+condition+' AS valid',ids)).valid) {
    if(table==='products')fail(422,'Selecione um produto cadastrado no catálogo.','PRODUCT_NOT_FOUND')
    fail(422,'Selecione uma imagem enviada para a loja.','IMAGE_NOT_FOUND')
  }
  return guard(db,condition,ids)
}
async function persist(env,req,user,kind,old,value) {
  const db=env.DB,statements=[]
  if(kind==='banners'){
    const rows=value.banners
    await validateBundled(env,req,references(rows),[...references(defaultBanners),...references(old.value.banners)])
    statements.push(
      guard(db,"(SELECT json_extract(data,'$.homeBanners') FROM settings WHERE id=1) IS ?",old.raw),
      await existingIds(db,'products',rows.map(b=>b.productId)),
      await existingIds(db,'assets',references(rows).filter(s=>s.startsWith('/api/media/')).map(s=>s.slice(11))),
      stmt(db,"UPDATE settings SET data=json_set(data,'$.homeBanners',json(?)) WHERE id=1",JSON.stringify(rows))
    )
  }else{
    const ids=JSON.stringify(value.ids)
    statements.push(
      guard(db,'('+featuredJson+')=? AND ('+featuredAppearanceSql+') IS ?',old.raw,old.appearance),
    )
    if (ids !== old.raw) statements.push(
      await existingIds(db,'products',value.ids),
      stmt(db,`WITH chosen AS (SELECT value AS id,CAST(key AS INTEGER)+1 AS rank FROM json_each(?))
        UPDATE products SET featured=(SELECT rank FROM chosen WHERE chosen.id=products.id),updatedAt=?
        WHERE COALESCE(featured,0)<>COALESCE((SELECT rank FROM chosen WHERE chosen.id=products.id),0)`,ids,now())
    )
    if (value.appearance && JSON.stringify(value.appearance) !== old.appearance) {
      const source = value.appearance.imageUrl
      const previous = old.value.appearance?.imageUrl
      if (source && source !== previous) {
        await validateBundled(env,req,[source],[])
        if (source.startsWith('/api/media/')) statements.push(await existingIds(db,'assets',[source.slice(11)]))
      }
      statements.push(stmt(db,"UPDATE settings SET data=json_set(data,'$.featuredAppearance',json(?)) WHERE id=1",JSON.stringify(value.appearance)))
    }
  }
  await db.batch([...statements,revise(db),audit(db,user,'home.'+kind+'.update',kind)])
}
export async function homeEditor(env,req,user,kind) {
  const old=await current(env.DB,kind),tag=await editorTag(kind,old.value)
  if(req.method==='GET')return json(old.value,200,{ETag:tag})
  const value=(kind==='banners'?bannersSchema:featuredSchema).parse(await body(req))
  if (kind === 'featured') {
    value.appearance ??= old.value.appearance
    if (value.appearance && !value.appearance.imageUrl) value.appearance.imageFrame = null
    if (!value.appearance) delete value.appearance
  }
  const nextTag=await editorTag(kind,value)
  if(req.headers.has('if-match') && req.headers.get('if-match')!==tag && nextTag!==tag)
    fail(409,'A seleção foi alterada em outro acesso. Atualize antes de salvar.','CONFLICT')
  if(nextTag!==tag)await persist(env,req,user,kind,old,value)
  return json(value,200,{ETag:nextTag})
}
