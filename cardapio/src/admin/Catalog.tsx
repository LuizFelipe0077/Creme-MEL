import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Layers3,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { api, ApiError, downloadApi, useAction, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Form, Modal, PageTitle, State, useConfirmation, useConfirmDraftRemoval, useConfirmEdit } from './UI'
import type { ImageFieldHandle } from './ImageField'
import { CategoryAppearance, CategoryIconField } from './CategoryAppearance'
import { categoryIconKey } from '../components/CategoryMedia'
import { FeaturedRow } from './Featured'
import { MoveButtons } from './HomeContent'
import { MainProductImage, ProductGalleryEditor } from './ProductImages'
import {
  dateTime,
  decimal,
  labelStatus,
  money,
  priceToCents,
  type AdminCategory,
  type AdminProduct,
  type Status,
} from './types'
import type { OptionGroup } from '../domain/types'
import { getProductImage } from '../data/images'

const statuses = Object.keys(labelStatus) as Status[]
function StatusField({ value, onChange }: { value: Status; onChange(value: Status): void }) {
  return (
    <Field label="Status">
      <select value={value} onChange={(e) => onChange(e.target.value as Status)}>
        {statuses.map((v) => (
          <option key={v} value={v}>
            {labelStatus[v]}
          </option>
        ))}
      </select>
    </Field>
  )
}
function StatusBadge({ value }: { value: Status }) {
  return <Badge tone={value === 'active' ? 'green' : 'neutral'}>{labelStatus[value]}</Badge>
}
function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}
const emptyProduct = (category: string): AdminProduct => ({
  id: '',
  name: '',
  category,
  description: '',
  ingredients: [],
  variants: [{ label: 'Unidade', cents: 0 }],
  groups: [],
  minQuantity: 1,
  maxQuantity: 99,
  order: 1,
  status: 'active',
  available: true,
  imageUrl: '',
  imageAlt: '',
  gallery: [],
})
type EditGroup = {
  id: OptionGroup['id']
  label: string
  min: number
  max: number
  options: { name: string; price: string }[]
}
function ProductForm({
  product,
  categories,
  products,
  onClose,
}: {
  product: AdminProduct
  categories: AdminCategory[]
  products: AdminProduct[]
  onClose(): void
}) {
  const confirmRemove = useConfirmDraftRemoval()
  const [draft, setDraft] = useState({ ...product })
  const [ingredients, setIngredients] = useState(product.ingredients.join(', ')),
    [photoBusy, setPhotoBusy] = useState(false)
  const [variants, setVariants] = useState(
    product.variants.map((v) => ({ label: v.label, price: decimal(v.cents) })),
  )
  const [groups, setGroups] = useState<EditGroup[]>(
    product.groups.map((g) => ({
      ...g,
      options: g.options.map((o) => ({ name: o.name, price: decimal(o.cents) })),
    })),
  )
  const action = useAction()
  const lastPosition = (category: string) =>
    products.filter((entry) => entry.category === category && entry.id !== product.id).length + 1
  function patch<K extends keyof AdminProduct>(key: K, value: AdminProduct[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }
  function changeGroup(index: number, next: EditGroup) {
    setGroups(groups.map((g, i) => (i === index ? next : g)))
  }
  function save() {
    void action.run(
      async () => {
        const opts = groups.map((g) => {
          if (g.min > g.max || g.max > g.options.length || !g.options.length)
            throw Error('Ajuste os limites do grupo ' + g.label + ' conforme a quantidade de opções.')
          const names = g.options.map((o) => o.name.trim())
          if (new Set(names).size !== names.length)
            throw Error('Cada opção de um grupo precisa ter um nome diferente.')
          return {
            ...g,
            options: g.options.map((o) => ({ name: o.name.trim(), cents: priceToCents(o.price) })),
          }
        })
        if (new Set(variants.map((v) => v.label.trim())).size !== variants.length)
          throw Error('Cada tamanho precisa ter um nome diferente.')
        const payload = {
          ...draft,
          featured: draft.id && draft.featured === product.featured ? undefined : draft.featured ?? null,
          ingredients: ingredients
            .split(',')
            .map((n) => n.trim())
            .filter(Boolean),
          variants: variants.map((v) => ({ label: v.label.trim(), cents: priceToCents(v.price) })),
          groups: opts,
        }
        return api(
          'products' + (draft.id ? '/' + encodeURIComponent(draft.id) : ''),
          draft.id ? 'PATCH' : 'POST',
          payload,
        )
      },
      'Produto salvo com sucesso.',
      onClose,
    )
  }
  const availableTypes = (['flavor', 'extras', 'sides'] as const).filter(
    (id) => !groups.some((g) => g.id === id),
  )
  return (
    <Modal wide title={draft.id ? 'Editar produto' : 'Novo produto'} onClose={onClose}>
      <Form
        onSubmit={save}
        busy={action.busy || photoBusy}
        error={action.error}
        submit="Salvar produto"
        onCancel={onClose}
      >
        <Field label="Nome do produto">
          <input
            required
            maxLength={140}
            value={draft.name}
            onChange={(e) => patch('name', e.target.value)}
          />
        </Field>
        <div className="adm-two">
          <Field label="Categoria">
            <select required value={draft.category} onChange={(e) => {
              const category = e.target.value
              setDraft((current) => ({
                ...current,
                category,
                order: category === product.category ? product.order : lastPosition(category),
              }))
            }}>
              <option value="">Selecione</option>
              {categories.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <StatusField
            value={draft.status}
            onChange={(v) => {
              setDraft({ ...draft, status: v, available: v === 'active' })
            }}
          />
        </div>
        {draft.status === 'active' && <label className="adm-check">
          <input type="checkbox" checked={draft.available} onChange={e=>patch('available',e.target.checked)}/>
          Disponível para adicionar ao pedido
        </label>}
        <Field label="Descrição">
          <textarea
            value={draft.description}
            onChange={(e) => patch('description', e.target.value)}
            maxLength={2000}
          />
        </Field>
        <Field label="Ingredientes separados por vírgula">
          <input value={ingredients} onChange={(e) => setIngredients(e.target.value)} />
        </Field>
        <section className="adm-fieldset">
          <div className="adm-section-title">
            <h3>Tamanhos e preços</h3>
            <button
              className="adm-link"
              type="button"
              onClick={() => setVariants([...variants, { label: '', price: '' }])}
            >
              <Plus size={14} />
              Adicionar tamanho
            </button>
          </div>
          {variants.map((v, i) => (
            <div className="adm-option-row" key={i}>
              <Field label={'Tamanho ' + (i + 1)}>
                <input
                  required
                  value={v.label}
                  onChange={(e) =>
                    setVariants(variants.map((x, n) => (i === n ? { ...x, label: e.target.value } : x)))
                  }
                />
              </Field>
              <Field label={'Preço (R$) ' + (i + 1)}>
                <input
                  required
                  inputMode="decimal"
                  pattern="[0-9]+([.,][0-9]{1,2})?"
                  value={v.price}
                  onChange={(e) =>
                    setVariants(variants.map((x, n) => (i === n ? { ...x, price: e.target.value } : x)))
                  }
                />
              </Field>
              <button
                type="button"
                aria-label={'Remover tamanho ' + (i + 1)}
                className="adm-icon"
                disabled={variants.length === 1}
                onClick={() =>
                  confirmRemove('o tamanho “' + (v.label || i + 1) + '”', () =>
                    setVariants(variants.filter((_, n) => n !== i)),
                  )
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </section>
        <section className="adm-fieldset">
          <div className="adm-section-title">
            <h3>Personalização</h3>
          </div>
          {groups.map((g, i) => (
            <div key={g.id} className="adm-group">
              <div className="adm-section-title">
                <strong>
                  {{ flavor: 'Sabores', extras: 'Adicionais', sides: 'Acompanhamentos' }[g.id]}
                </strong>
                <button
                  className="adm-link"
                  type="button"
                  onClick={() =>
                    confirmRemove('o grupo “' + g.label + '”', () =>
                      setGroups(groups.filter((_, n) => n !== i)),
                    )
                  }
                >
                  Remover grupo
                </button>
              </div>
              <Field label="Nome exibido">
                <input
                  value={g.label}
                  required
                  onChange={(e) => changeGroup(i, { ...g, label: e.target.value })}
                />
              </Field>
              <div className="adm-two">
                <Field label="Mínimo de escolhas">
                  <input
                    type="number"
                    min="0"
                    max={g.options.length}
                    value={g.min}
                    onChange={(e) => changeGroup(i, { ...g, min: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Máximo de escolhas">
                  <input
                    type="number"
                    min="1"
                    max={g.options.length}
                    value={g.max}
                    onChange={(e) => changeGroup(i, { ...g, max: Number(e.target.value) })}
                  />
                </Field>
              </div>
              {g.options.map((opt, j) => (
                <div key={j} className="adm-option-row">
                  <Field label={'Opção ' + (j + 1)}>
                    <input
                      required
                      value={opt.name}
                      onChange={(e) =>
                        changeGroup(i, {
                          ...g,
                          options: g.options.map((o, n) =>
                            n === j ? { ...o, name: e.target.value } : o,
                          ),
                        })
                      }
                    />
                  </Field>
                  <Field label="Acréscimo (R$)">
                    <input
                      required
                      inputMode="decimal"
                      value={opt.price}
                      onChange={(e) =>
                        changeGroup(i, {
                          ...g,
                          options: g.options.map((o, n) =>
                            n === j ? { ...o, price: e.target.value } : o,
                          ),
                        })
                      }
                    />
                  </Field>
                  <button
                    type="button"
                    className="adm-icon"
                    aria-label="Remover opção"
                    disabled={g.options.length === 1}
                    onClick={() =>
                      confirmRemove('a opção “' + (opt.name || j + 1) + '”', () =>
                        changeGroup(i, { ...g, options: g.options.filter((_, n) => n !== j) }),
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="adm-link"
                onClick={() =>
                  changeGroup(i, { ...g, options: [...g.options, { name: '', price: '0,00' }] })
                }
              >
                <Plus size={15} />
                Adicionar opção
              </button>
            </div>
          ))}
          <div className="adm-actions">
            {availableTypes.map((id) => (
              <button
                key={id}
                type="button"
                className="adm-btn subtle"
                onClick={() =>
                  setGroups([
                    ...groups,
                    {
                      id,
                      label: { flavor: 'Sabor', sides: 'Acompanhamentos', extras: 'Adicionais' }[id],
                      min: id === 'flavor' ? 1 : 0,
                      max: 1,
                      options: [{ name: '', price: '0,00' }],
                    },
                  ])
                }
              >
                <Plus size={15} />
                {{ flavor: 'Sabores', extras: 'Adicionais', sides: 'Acompanhamentos' }[id]}
              </button>
            ))}
          </div>
        </section>
        <MainProductImage
          product={draft}
          onChange={setDraft}
          onBusy={setPhotoBusy}
        />
        <Field label="Texto alternativo da imagem">
          <input value={draft.imageAlt || ''} onChange={(e) => patch('imageAlt', e.target.value)} />
        </Field>
        <ProductGalleryEditor
          product={draft}
          onChange={setDraft}
          onBusy={setPhotoBusy}
        />
        <div className="adm-two">
          <Field label="Ordem no cardápio" hint="A posição conta apenas dentro da categoria selecionada.">
            <input
              type="number"
              min="1"
              max={lastPosition(draft.category)}
              required
              value={draft.order}
              onChange={(e) => patch('order', Number(e.target.value))}
            />
          </Field>
          <Field label="Posição nos destaques" hint="Deixe vazio para retirar dos destaques.">
            <input
              type="number"
              min="1"
              value={draft.featured ?? ''}
              onChange={(e) => patch('featured', e.target.value ? Number(e.target.value) : undefined)}
            />
          </Field>
        </div>
      </Form>
    </Modal>
  )
}
export function Products() {
  const confirmEdit = useConfirmEdit()
  const confirm = useConfirmation()
  const products = useResource<{ products: AdminProduct[] }>('products'),
    categories = useResource<{ categories: AdminCategory[] }>('categories')
  const [edit, setEdit] = useState<AdminProduct | null>(null),
    [remove, setRemove] = useState<AdminProduct | null>(null)
  const [term, setTerm] = useState(''),
    [cat, setCat] = useState(''),
    [status, setStatus] = useState('')
  const action = useAction(),
    list = products.data?.products || [],
    cats = categories.data?.categories || []
  const results = list.filter(
    (p) =>
      normalize(p.name).includes(normalize(term)) &&
      (!cat || p.category === cat) &&
      (!status || p.status === status),
  )
  const groups = new Map(cats.map((c) => [c.id, { name: c.name, products: [] as AdminProduct[] }]))
  const categoryProducts = new Map<string, AdminProduct[]>()
  for (const product of list) {
    const entries = categoryProducts.get(product.category) ?? []
    entries.push(product)
    categoryProducts.set(product.category, entries)
  }
  for (const product of results) {
    const group = groups.get(product.category)
    if (group) {
      group.products.push(product)
    } else {
      const uncategorized = groups.get('') ?? { name: 'Sem categoria', products: [] }
      uncategorized.products.push(product)
      groups.set('', uncategorized)
    }
  }
  return (
    <>
      <PageTitle
        title="Produtos"
        description="Preços, tamanhos e disponibilidade do cardápio."
        actions={
          <button
            className="adm-btn primary"
            disabled={!cats.length}
            onClick={() => {
              const category = cats.find((c) => c.id === cat && c.status === 'active')?.id ||
                cats.find((c) => c.status === 'active')?.id || ''
              setEdit({ ...emptyProduct(category), order: (categoryProducts.get(category)?.length ?? 0) + 1 })
            }}
          >
            <Plus size={17} />
            Novo produto
          </button>
        }
      />
      <div className="adm-panel">
        <div className="adm-filters">
          <label className="adm-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Buscar produtos"
              placeholder="Buscar produto"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
          <select aria-label="Filtrar categoria" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas as categorias</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select aria-label="Filtrar status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos os status</option>
            {statuses.map((s) => (
              <option value={s} key={s}>
                {labelStatus[s]}
              </option>
            ))}
          </select>
          <button
            className="adm-btn"
            disabled={action.busy}
            onClick={() => action.run(() => downloadApi('export/products', 'produtos.json'))}
          >
            Exportar cadastro
          </button>
        </div>
        <State
          loading={products.isLoading || categories.isLoading}
          error={products.error || categories.error}
          retry={() => {
            void products.refetch()
            void categories.refetch()
          }}
        />
        <Feedback error={action.error} />
        {results.length > 0 ? (
          <div className="adm-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Preço inicial</th>
                  <th>Status</th>
                  <th>Atualização</th>
                  <th scope="col" className="adm-product-actions">Ações</th>
                </tr>
              </thead>
              {[...groups].filter(([, group]) => group.products.length > 0).map(([id, group]) => (
                <tbody key={id}>
                  {!cat && (
                    <tr className="adm-product-category">
                      <th scope="rowgroup" colSpan={5}>
                        <h2>{group.name}</h2>
                      </th>
                    </tr>
                  )}
                  {group.products.map((p) => {
                    const photo = p.imageUrl || getProductImage(p.slug || p.id)?.src
                    const siblings = categoryProducts.get(p.category)!
                    const index = siblings.indexOf(p)
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="adm-cell-title">
                            {photo ? (
                              <img alt="" src={photo} />
                            ) : (
                              <span className="adm-thumb">
                                <Layers3 size={18} />
                              </span>
                            )}
                            <div>
                              <strong>{p.name}</strong>
                              <small>
                                {cat && group.name + ' · '}
                                {p.variants.length}{' '}
                                {p.variants.length === 1 ? 'variante' : 'variantes'}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td className="adm-money">{money(Math.min(...p.variants.map((v) => v.cents)))}</td>
                        <td>
                          {p.status==='active'&&!p.available?<Badge tone="gold">Indisponível</Badge>:<StatusBadge value={p.status} />}
                        </td>
                        <td>{dateTime(p.updatedAt)}</td>
                        <td className="adm-product-actions">
                          <div className="adm-row-actions">
                            <MoveButtons
                              label={p.name}
                              index={index}
                              length={siblings.length}
                              busy={action.busy}
                              onMove={(direction) => {
                                const neighbor = siblings[index + direction]
                                confirm({
                                  title: direction < 0 ? 'Subir produto?' : 'Descer produto?',
                                  message: 'O produto “' + p.name + '” trocará de posição com “' + neighbor.name + '” nesta categoria.',
                                }, () => action.run(
                                  () => api('products/' + encodeURIComponent(p.id) + '/move', 'PATCH', { direction, neighborId: neighbor.id }),
                                  'Ordem atualizada.',
                                ))
                              }}
                            />
                            <button
                              className="adm-icon"
                              title="Editar"
                              aria-label={'Editar ' + p.name}
                              onClick={() => confirmEdit('“' + p.name + '”', () => setEdit(p))}
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              className="adm-icon"
                              title="Duplicar"
                              aria-label={'Duplicar ' + p.name}
                              onClick={() =>
                                setEdit({
                                  ...p,
                                  id: '',
                                  slug: undefined,
                                  name: p.name + ' (cópia)',
                                  status: 'inactive',
                                  available: false,
                                  order: siblings.length + 1,
                                })
                              }
                            >
                              <Copy size={15} />
                            </button>
                            <button
                              className="adm-icon"
                              title="Excluir"
                              aria-label={'Excluir ' + p.name}
                              onClick={() => {
                                action.clear()
                                setRemove(p)
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
            </table>
          </div>
        ) : (
          !products.isLoading &&
          !products.error && (
            <Empty
              title="Nenhum produto encontrado"
              description="Confira os filtros ou cadastre um produto."
            />
          )
        )}
      </div>
      {edit && (
        <ProductForm
          key={edit.id || 'new'}
          product={edit}
          categories={cats}
          products={list}
          onClose={() => setEdit(null)}
        />
      )}
      {remove && (
        <Confirm
          title="Excluir produto?"
          message={remove.name + '. O histórico de pedidos será preservado.'}
          action="Confirmar exclusão"
          busy={action.busy}
          error={action.error}
          onClose={() => setRemove(null)}
          onConfirm={() =>
            action.run(
              () => api('products/' + remove.id, 'DELETE'),
              'Produto removido do cadastro.',
              () => setRemove(null),
            )
          }
        />
      )}
    </>
  )
}
const emptyCategory: AdminCategory = {
  id: '',
  name: '',
  description: '',
  icon: 'icecream',
  imageUrl: '',
  order: 1,
  status: 'active',
}
function CategoryForm({ initial, onClose }: { initial: AdminCategory; onClose(): void }) {
  const [v, set] = useState(() => ({ ...initial, icon: categoryIconKey(initial.icon, initial.id) })),
    action = useAction(),
    [photoBusy, setPhotoBusy] = useState(false)
  const photo = useRef<ImageFieldHandle>(null)
  return (
    <Modal title={v.id ? 'Editar categoria' : 'Nova categoria'} onClose={() => {
      if (!action.busy && !photoBusy) onClose()
    }}>
      <Form
        busy={action.busy || photoBusy}
        error={action.error}
        onCancel={onClose}
        submit="Salvar categoria"
        savesPendingPhoto
        onSubmit={() =>
          action.run(
            async () => {
              if (v.imageFrame || initial.imageFrame) {
                const { categoryImageFrames } = await api<{ categoryImageFrames?: boolean }>('categories')
                if (!categoryImageFrames)
                  throw Error('O serviço em execução não confirma suporte ao enquadramento. Reinicie pela versão atual do “Abrir sistema.cmd” e tente salvar novamente.')
              }
              const imageUrl = (await photo.current?.uploadPending()) ?? v.imageUrl
              return api('categories' + (v.id ? '/' + v.id : ''), v.id ? 'PATCH' : 'POST', { ...v, imageUrl })
            },
            'Categoria salva com sucesso.',
            onClose,
          )
        }
      >
        <Field label="Nome da categoria">
          <input
            required
            maxLength={100}
            value={v.name}
            onChange={(e) => set({ ...v, name: e.target.value })}
          />
        </Field>
        <Field label="Descrição">
          <textarea
            maxLength={1000}
            value={v.description || ''}
            onChange={(e) => set({ ...v, description: e.target.value })}
          />
        </Field>
        <div className="adm-two">
          <CategoryIconField category={v} onChange={(icon) => set({ ...v, icon })} />
          <StatusField value={v.status} onChange={(status) => set({ ...v, status })} />
        </div>
        <Field label="Ordem de exibição">
          <input
            type="number"
            min="0"
            required
            value={v.order}
            onChange={(e) => set({ ...v, order: Number(e.target.value) })}
          />
        </Field>
        <div inert={action.busy}>
          <CategoryAppearance
            photo={photo}
            category={v}
            onChange={(changes) => set((current) => ({ ...current, ...changes }))}
            onBusy={setPhotoBusy}
          />
        </div>
      </Form>
    </Modal>
  )
}
function DeleteCategoryDialog({ category, onClose }: { category: AdminCategory; onClose(): void }) {
  const path = 'categories/' + encodeURIComponent(category.id)
  const check = useQuery({
    queryKey: ['category-deletion', category.id],
    queryFn: async () => {
      const data = await api<{ productCount: number }>(path + '/deletion')
      if (!Number.isSafeInteger(data.productCount) || data.productCount < 0)
        throw Error('O serviço em execução não retornou a contagem de produtos. Confira se o sistema está na versão atual.')
      return data
    },
    refetchOnMount: 'always',
    retry: false,
  })
  const action = useAction()
  if (check.isFetching || check.isError || !check.data) {
    return (
      <Modal title="Verificar exclusão da categoria" onClose={onClose}>
        <State loading={check.isFetching || check.isPending} error={check.error} retry={check.refetch} />
      </Modal>
    )
  }
  const count = check.data.productCount
  if (count > 0) {
    return (
      <Modal title="Categoria com produtos vinculados" onClose={onClose}
        description={'“' + category.name + '” ainda tem ' + count + (count === 1 ? ' produto vinculado. ' : ' produtos vinculados. ') +
          'Realoque ou exclua todos os produtos antes de excluir a categoria. Produtos inativos e arquivados também contam.'}>
        <div className="adm-bottom">
          <button type="button" className="adm-btn" onClick={onClose}>Entendi</button>
        </div>
      </Modal>
    )
  }
  return (
    <Confirm
      title="Excluir categoria?"
      message={'Tem certeza de que deseja excluir “' + category.name + '”?'}
      action="Excluir categoria"
      busy={action.busy}
      error={action.error}
      onClose={onClose}
      onConfirm={() => action.run(async () => {
        try {
          return await api(path, 'DELETE')
        } catch (error) {
          if (error instanceof ApiError && error.code === 'CATEGORY_HAS_PRODUCTS') await check.refetch()
          throw error
        }
      }, 'Categoria excluída.', onClose)}
    />
  )
}

export function Categories() {
  const confirmEdit = useConfirmEdit()
  const query = useResource<{ categories: AdminCategory[] }>('categories'),
    [edit, setEdit] = useState<AdminCategory | null>(null),
    [remove, setRemove] = useState<AdminCategory | null>(null)
  const list = [...(query.data?.categories || [])].sort((a, b) => a.order - b.order)
  return (
    <>
      <PageTitle
        title="Categorias"
        description="Organize as seções e a ordem de leitura do cardápio."
        actions={
          <button
            className="adm-btn primary"
            onClick={() =>
              setEdit({ ...emptyCategory, order: Math.max(0, ...list.map((c) => c.order)) + 1 })
            }
          >
            <Plus size={16} />
            Nova categoria
          </button>
        }
      />
      <State loading={query.isLoading} error={query.error} retry={query.refetch} />
      <div className="adm-panel">
        <FeaturedRow categories={list} />
        {list.map((c, i) => (
          <div key={c.id} className="adm-list-row">
            <div className="adm-cell-title">
              {c.imageUrl ? (
                <img src={c.imageUrl} alt="" />
              ) : (
                <span className="adm-thumb">
                  <Layers3 size={18} />
                </span>
              )}
              <div>
                <strong>{c.name}</strong>
                <small>{c.description || 'Ordem ' + c.order}</small>
              </div>
            </div>
            <div className="adm-row-actions">
              <StatusBadge value={c.status} />
              <button
                className="adm-icon"
                aria-label={'Ajustar posição de ' + c.name}
                title="Ajustar posição"
                onClick={() => confirmEdit('a posição de “' + c.name + '”', () => setEdit(c), 'Ajustar')}
              >
                {i === 0 ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
              </button>
              <button className="adm-icon" aria-label={'Editar ' + c.name} onClick={() => confirmEdit('“' + c.name + '”', () => setEdit(c))}>
                <Edit3 size={16} />
              </button>
              <button
                className="adm-icon"
                aria-label={'Excluir ' + c.name}
                onClick={() => setRemove(c)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {edit && <CategoryForm initial={edit} onClose={() => setEdit(null)} />}
      {remove && <DeleteCategoryDialog key={remove.id} category={remove} onClose={() => setRemove(null)} />}
    </>
  )
}
