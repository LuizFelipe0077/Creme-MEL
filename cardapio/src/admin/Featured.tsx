import { useRef, useState } from 'react'
import { ArrowUpRight, Pencil, Plus, Sparkles, X } from 'lucide-react'
import { api, useAction, useResource } from './api'
import { Empty, Field, Form, Modal, State, useConfirmDraftRemoval, useConfirmEdit } from './UI'
import { MoveButtons, ProductIdentity, moveItem, useHomeContent, type Revision } from './HomeContent'
import { CategoryAppearance } from './CategoryAppearance'
import type { ImageFieldHandle } from './ImageField'
import { defaultFeaturedImage } from '../data/images'
import type { FeaturedAppearance } from '../domain/home'
import type { AdminProduct, AdminCategory } from './types'

type Selection = { ids: string[]; appearance?: FeaturedAppearance }

function FeaturedEditor({
  initial,
  categories,
  onClose,
}: {
  initial: Revision<Selection>
  categories: AdminCategory[]
  onClose(): void
}) {
  const confirmRemove = useConfirmDraftRemoval()
  const products = useResource<{ products: AdminProduct[] }>('products')
  const [ids, setIds] = useState(initial.value.ids)
  const [choice, setChoice] = useState('')
  const [appearance, setAppearance] = useState<FeaturedAppearance>(
    initial.value.appearance ?? { imageUrl: defaultFeaturedImage, imageFrame: null },
  )
  const [photoBusy, setPhotoBusy] = useState(false)
  const photo = useRef<ImageFieldHandle>(null)
  const action = useAction()
  const catalog = products.data?.products ?? []
  const available = catalog.filter((p) => p.status === 'active' && !ids.includes(p.id))
  return (
    <Modal
      title="Destaques da Home"
      onClose={() => {
        if (!action.busy && !photoBusy) onClose()
      }}
    >
      <Form
        submit="Salvar destaques"
        busy={action.busy || photoBusy || !products.data}
        error={action.error}
        onCancel={onClose}
        savesPendingPhoto
        onSubmit={() =>
          action.run(
            async () => {
              const imageUrl = (await photo.current?.uploadPending()) ?? appearance.imageUrl
              const changed = initial.value.appearance || imageUrl !== defaultFeaturedImage || appearance.imageFrame
              return api('featured', 'PATCH', {
                ids,
                ...(changed && { appearance: { ...appearance, imageUrl } }),
              }, { ifMatch: initial.etag })
            },
            'Destaques atualizados.',
            onClose,
          )
        }
      >
        <div className="adm-home-intro">
          <p>Escolha os produtos e a ordem em que aparecem na primeira categoria do cardápio.</p>
          <a className="adm-link" href="/" target="_blank" rel="noopener noreferrer">
            Ver Home publicada <ArrowUpRight size={15} />
          </a>
        </div>
        <div inert={action.busy}>
          <CategoryAppearance
            category={{ id: 'destaques', name: 'Destaques', ...appearance }}
            onChange={(changes) => setAppearance((current) => ({ ...current, ...changes }))}
            onBusy={setPhotoBusy}
            photo={photo}
            previewToggleLabel="Ver ajustes da imagem"
          />
        </div>
        <State loading={products.isLoading} error={products.error} retry={products.refetch} />
        {products.data && (
          <>
            <div className="adm-home-add">
              <Field label="Adicionar produto">
                <select value={choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">Selecione um produto</option>
                  {available.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <button
                type="button"
                className="adm-btn"
                disabled={!choice || action.busy}
                onClick={() => {
                  setIds([...ids, choice])
                  setChoice('')
                }}
              >
                <Plus size={15} />
                Adicionar
              </button>
            </div>
            {ids.length ? (
              <ol className="adm-home-selection">
                {ids.map((id, index) => {
                  const product = catalog.find((p) => p.id === id)
                  return (
                    <li key={id}>
                      {product ? (
                        <ProductIdentity product={product} categories={categories} />
                      ) : (
                        <strong>{id}</strong>
                      )}
                      <div className="adm-row-actions">
                        <MoveButtons
                          label={product?.name || id}
                          index={index}
                          length={ids.length}
                          onMove={(step) => setIds(moveItem(ids, index, step))}
                          busy={action.busy}
                        />
                        <button
                          type="button"
                          className="adm-icon"
                          disabled={action.busy}
                          aria-label={'Remover dos destaques ' + (product?.name || id)}
                          onClick={() =>
                            confirmRemove('“' + (product?.name || id) + '” dos destaques', () =>
                              setIds(ids.filter((i) => i !== id)),
                            )
                          }
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <Empty
                title="Nenhum produto em destaque"
                description="Adicione um produto do catálogo para começar."
              />
            )}
          </>
        )}
      </Form>
    </Modal>
  )
}

export function FeaturedRow({ categories }: { categories: AdminCategory[] }) {
  const confirmEdit = useConfirmEdit()
  const featured = useHomeContent<Selection>('featured')
  const [editing, setEditing] = useState<Revision<Selection> | null>(null)
  const count = featured.data?.value.ids.length
  return (
    <>
      <div className="adm-list-row adm-featured-row">
        <div className="adm-cell-title">
          <span className="adm-thumb">
            <Sparkles size={19} />
          </span>
          <div>
            <strong>Destaques</strong>
            <small>
              Primeira categoria da Home
              {count !== undefined && ' · ' + count + (count === 1 ? ' produto' : ' produtos')}
            </small>
          </div>
        </div>
        <button
          type="button"
          className="adm-btn"
          disabled={!featured.data}
          onClick={() => confirmEdit('os destaques da Home', () => setEditing(featured.data!))}
        >
          <Pencil size={15} />
          Editar destaques
        </button>
      </div>
      <State loading={false} error={featured.error} retry={featured.refetch} />
      {editing && (
        <FeaturedEditor initial={editing} categories={categories} onClose={() => setEditing(null)} />
      )}
    </>
  )
}
