import { useState } from 'react'
import { ArrowUpRight, Eye, EyeOff, Image, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Banner, BannerDevice, BannerFrame } from '../domain/home'
import { ApiError, api, useAction, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Form, Modal, PageTitle, State, useConfirmation, useConfirmEdit, type Confirmation } from './UI'
import { ImageField } from './ImageField'
import { BannerPreview } from './BannerPreview'
import { MoveButtons, ProductIdentity, moveItem, useHomeContent, type Revision } from './HomeContent'
import type { AdminCategory, AdminProduct } from './types'

type Campaigns = { banners: Banner[] }
type Editor = { initial: Banner; source: Revision<Campaigns>; isNew: boolean }
const tabs = ['Conteúdo', 'Imagens', 'Destino', 'Prévia'] as const
type Tab = (typeof tabs)[number]
const incompatibleFrames =
  'O serviço em execução não aceitou o enquadramento por dispositivo. Feche o serviço, abra a versão atual pelo “Abrir sistema.cmd” e tente salvar novamente.'

function legacyFrameError(error: unknown, banners: Banner[]) {
  if (!(error instanceof ApiError) || error.status !== 422) return false
  const row = /^banners\.(\d+)$/.exec(error.fields[0] ?? '')
  return row && error.message.startsWith('Revise o campo banners.') && !!banners[Number(row[1])]?.frames
}
const emptyBanner = (): Banner => ({
  id: crypto.randomUUID(),
  name: '',
  title: '',
  description: '',
  button: '',
  eyebrow: '',
  image: '',
  mobileImage: '',
  productId: '',
  active: true,
  positionX: 50,
  positionY: 50,
  fit: 'contain',
  layout: 'inset',
})

function textHint(value: string | undefined, suggested: number, extra = '') {
  const length = value?.length ?? 0
  return (
    length +
    ' de ' +
    suggested +
    ' caracteres recomendados.' +
    (length > suggested ? ' Confira se o texto cabe na prévia.' : '') +
    (extra ? ' ' + extra : '')
  )
}

function BannerEditor({
  editor,
  products,
  categories,
  onClose,
}: {
  editor: Editor
  products: AdminProduct[]
  categories: AdminCategory[]
  onClose(): void
}) {
  const [draft, setDraft] = useState(editor.initial)
  const [tab, setTab] = useState<Tab>('Conteúdo')
  const [upload, setUpload] = useState({ desktop: false, mobile: false })
  const [error, setError] = useState('')
  const action = useAction()
  const saving = action.busy || upload.desktop || upload.mobile
  const target = products.find((p) => p.id === draft.productId)
  function patch<K extends keyof Banner>(key: K, value: Banner[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setError('')
    action.clear()
  }
  function updateFrame(device: BannerDevice, frame?: BannerFrame) {
    setDraft((current) => {
      const frames = { ...current.frames }
      if (frame) frames[device] = frame
      else delete frames[device]
      return { ...current, frames: Object.keys(frames).length ? frames : undefined }
    })
    setError('')
    action.clear()
  }
  function save() {
    if (!draft.image) {
      setTab('Imagens')
      setError('Escolha e aplique a imagem principal.')
      return
    }
    if (!target) {
      setTab('Destino')
      setError('Selecione um produto de destino.')
      return
    }
    const banners = editor.isNew
      ? [...editor.source.value.banners, draft]
      : editor.source.value.banners.map((b) => (b.id === draft.id ? draft : b))
    action.run(
      async () => {
        try {
          return await api('banners', 'PATCH', { banners }, { ifMatch: editor.source.etag })
        } catch (err) {
          if (legacyFrameError(err, banners)) throw Error(incompatibleFrames)
          if (err instanceof ApiError) {
            const [section, index, field] = (err.fields[0] ?? '').split('.')
            if (section === 'banners' && banners[Number(index)]?.id === draft.id) {
              if (field === 'frames' || field === 'positionX' || field === 'positionY')
                setTab('Prévia')
              else if (field === 'image' || field === 'mobileImage') setTab('Imagens')
              else if (field === 'productId') setTab('Destino')
              else if (field) setTab('Conteúdo')
            }
          }
          throw err
        }
      },
      'Banner salvo.',
      onClose,
    )
  }
  return (
    <Modal
      wide
      explicitClose
      title={editor.isNew ? 'Novo banner' : 'Editar banner'}
      onClose={() => {
        if (!saving) onClose()
      }}
    >
      <Form
        busy={saving}
        onCancel={onClose}
        error={error || action.error}
        submit="Salvar banner"
        onSubmit={save}
      >
        <div className="adm-tabs adm-home-tabs" role="group" aria-label="Seção do editor">
          {tabs.map((t) => (
            <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <div hidden={tab !== 'Conteúdo'} className="adm-campaign-fields">
          <Field label="Nome interno da campanha" hint={textHint(draft.name, 60)}>
            <input
              maxLength={100}
              value={draft.name}
              placeholder="Nome para identificar no painel"
              onChange={(e) => patch('name', e.target.value)}
            />
          </Field>
          <div className="adm-two">
            <Field label="Chamada acima do título" hint={textHint(draft.eyebrow, 20)}>
              <input
                maxLength={100}
                value={draft.eyebrow}
                onChange={(e) => patch('eyebrow', e.target.value)}
              />
            </Field>
            <Field label="Texto do botão" hint={textHint(draft.button, 16)}>
              <input
                maxLength={75}
                value={draft.button}
                onChange={(e) => patch('button', e.target.value)}
              />
            </Field>
          </div>
          <Field label="Título" hint={textHint(draft.title, 32)}>
            <input
              maxLength={160}
              value={draft.title}
              onChange={(e) => patch('title', e.target.value)}
            />
          </Field>
          <Field
            label="Descrição"
            hint={textHint(
              draft.description,
              54,
              'Se a arte já contém os textos, deixe os campos correspondentes em branco.',
            )}
          >
            <textarea
              rows={2}
              maxLength={500}
              value={draft.description}
              onChange={(e) => patch('description', e.target.value)}
            />
          </Field>
          <details className="adm-campaign-details">
            <summary>Textos específicos para desktop e tablet</summary>
            <div className="adm-campaign-fields">
              <Field
                label="Título no desktop"
                hint={textHint(draft.desktopTitle, 52, 'Deixe em branco para usar o título padrão.')}
              >
                <input
                  maxLength={160}
                  value={draft.desktopTitle || ''}
                  onChange={(e) => patch('desktopTitle', e.target.value || undefined)}
                />
              </Field>
              <Field
                label="Descrição no desktop"
                hint={textHint(
                  draft.desktopDescription,
                  86,
                  'Deixe em branco para usar a descrição padrão.',
                )}
              >
                <textarea
                  maxLength={500}
                  value={draft.desktopDescription || ''}
                  onChange={(e) => patch('desktopDescription', e.target.value || undefined)}
                />
              </Field>
            </div>
          </details>
          <label className="adm-check">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(e) => patch('active', e.target.checked)}
            />{' '}
            Banner ativo
          </label>
        </div>
        <div hidden={tab !== 'Imagens'} className="adm-campaign-fields">
          <p className="adm-muted">
            Para fotos de produto, prefira 3:2 no desktop e 4:5 no smartphone. Confira o enquadramento na
            prévia.
          </p>
          <ImageField
            label="Imagem principal"
            value={draft.image}
            maxDimension={1920}
            onChange={(url) => patch('image', url)}
            onBusy={(b) => setUpload((s) => ({ ...s, desktop: b }))}
          />
          <ImageField
            label="Imagem para smartphone (opcional)"
            value={draft.mobileImage}
            maxDimension={1440}
            onChange={(url) => patch('mobileImage', url)}
            onBusy={(b) => setUpload((s) => ({ ...s, mobile: b }))}
          />
        </div>
        <div hidden={tab !== 'Destino'} className="adm-campaign-fields">
          <Field
            label="Produto de destino"
            hint="Ao tocar no banner, o cliente abre os detalhes deste produto."
          >
            <select value={draft.productId} onChange={(e) => patch('productId', e.target.value)}>
              <option value="">Selecione um produto</option>
              {products
                .filter((p) => p.status === 'active' || p.id === draft.productId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {categories.find((c) => c.id === p.category)?.name || p.category}
                  </option>
                ))}
            </select>
          </Field>
          {target && (
            <div className="adm-home-target">
              <ProductIdentity product={target} categories={categories} showId />
            </div>
          )}
        </div>
        {tab === 'Prévia' &&
          (draft.image ? (
            <BannerPreview banner={draft} onFrameChange={updateFrame} />
          ) : (
            <Empty
              title="Adicione a imagem principal"
              description="A prévia usa a imagem e os textos desta campanha."
            />
          ))}
      </Form>
    </Modal>
  )
}

export function Banners() {
  const confirm = useConfirmation()
  const confirmEdit = useConfirmEdit()
  const content = useHomeContent<Campaigns>('banners')
  const products = useResource<{ products: AdminProduct[] }>('products')
  const categories = useResource<{ categories: AdminCategory[] }>('categories')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [remove, setRemove] = useState<{ id: string; name: string; source: Revision<Campaigns> } | null>(
    null,
  )
  const action = useAction()
  const list = content.data?.value.banners ?? []
  const catalog = products.data?.products ?? []
  const ready = !!(content.data && products.data && categories.data)
  function save(banners: Banner[], prompt: Confirmation, message: string) {
    const source = content.data
    if (!source) return
    confirm(prompt, () =>
      action.run(() => api('banners', 'PATCH', { banners }, { ifMatch: source.etag }), message),
    )
  }
  function open(banner: Banner, isNew: boolean) {
    if (content.data && ready) setEditor({ initial: banner, source: content.data, isNew })
  }
  return (
    <>
      <PageTitle
        title="Banners da Home"
        description="Gerencie as campanhas do carrossel e os produtos que elas apresentam."
        actions={
          <>
            <a className="adm-btn" href="/" target="_blank" rel="noopener noreferrer">
              Ver Home <ArrowUpRight size={15} />
            </a>
            <button
              className="adm-btn primary"
              disabled={!ready || action.busy || list.length >= 40}
              onClick={() => open(emptyBanner(), true)}
            >
              <Plus size={16} />
              Novo banner
            </button>
          </>
        }
      />
      <State loading={content.isLoading} error={content.error} retry={content.refetch} />
      <State loading={false} error={products.error} retry={products.refetch} />
      <State loading={false} error={categories.error} retry={categories.refetch} />
      <Feedback error={action.error} />
      {content.data && (
        <div className="adm-panel adm-campaign-list">
          {list.length ? (
            <ol>
              {list.map((b, index) => {
                const product = catalog.find((p) => p.id === b.productId)
                const name = b.name || b.title || product?.name || 'Campanha sem nome'
                return (
                  <li key={b.id} className="adm-campaign-row">
                    <div className="adm-campaign-name">
                      {b.image ? (
                        <img src={b.image} alt="" loading="lazy" />
                      ) : (
                        <span className="adm-thumb">
                          <Image size={20} />
                        </span>
                      )}
                      <div>
                        <strong>{name}</strong>
                        <small>{product?.name || b.productId}</small>
                      </div>
                    </div>
                    <Badge tone={b.active ? 'green' : 'neutral'}>{b.active ? 'Ativo' : 'Inativo'}</Badge>
                    <div className="adm-row-actions">
                      <MoveButtons
                        label={name}
                        index={index}
                        length={list.length}
                        busy={action.busy}
                        onMove={(step) =>
                          save(
                            moveItem(list, index, step),
                            {
                              title: 'Mover “' + name + '” ' + (step < 0 ? 'para cima?' : 'para baixo?'),
                              message: 'A ordem das campanhas será atualizada na Home.',
                            },
                            'Ordem dos banners salva.',
                          )
                        }
                      />
                      <button
                        className="adm-icon"
                        disabled={action.busy}
                        aria-label={(b.active ? 'Desativar ' : 'Ativar ') + name}
                        title={b.active ? 'Desativar' : 'Ativar'}
                        onClick={() =>
                          save(
                            list.map((v) => (v.id === b.id ? { ...v, active: !v.active } : v)),
                            {
                              title: (b.active ? 'Desativar ' : 'Ativar ') + '“' + name + '”?',
                              message: b.active
                                ? 'O banner deixará de aparecer no carrossel da Home.'
                                : 'O banner ativo poderá aparecer no carrossel da Home.',
                            },
                            b.active ? 'Banner desativado.' : 'Banner ativado.',
                          )
                        }
                      >
                        {b.active ? <Eye size={17} /> : <EyeOff size={17} />}
                      </button>
                      <button
                        className="adm-icon"
                        disabled={!ready || action.busy}
                        aria-label={'Editar ' + name}
                        title="Editar"
                        onClick={() => confirmEdit('o banner “' + name + '”', () => open(b, false))}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        className="adm-icon"
                        disabled={action.busy}
                        aria-label={'Remover ' + name}
                        title="Remover"
                        onClick={() => {
                          action.clear()
                          setRemove({ id: b.id, name, source: content.data! })
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ol>
          ) : (
            <Empty
              title="Nenhum banner cadastrado"
              description="Adicione uma campanha para exibi-la na Home."
            />
          )}
        </div>
      )}
      {editor && (
        <BannerEditor
          editor={editor}
          products={catalog}
          categories={categories.data?.categories ?? []}
          onClose={() => setEditor(null)}
        />
      )}
      {remove && (
        <Confirm
          title="Remover banner?"
          message={'A campanha “' + remove.name + '” será retirada do painel e da Home.'}
          busy={action.busy}
          error={action.error}
          onClose={() => setRemove(null)}
          action="Remover banner"
          onConfirm={() =>
            action.run(
              () =>
                api(
                  'banners',
                  'PATCH',
                  { banners: remove.source.value.banners.filter((b) => b.id !== remove.id) },
                  { ifMatch: remove.source.etag },
                ),
              'Banner removido.',
              () => setRemove(null),
            )
          }
        />
      )}
    </>
  )
}
