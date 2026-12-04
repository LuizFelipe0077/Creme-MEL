import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Plus, ShoppingBag } from 'lucide-react'
import { productGallery } from '../../components/Media'
import {
  categoryName,
  description,
  initialSelection,
  MAX_NOTE,
  selectionFor,
  unitPrice,
} from '../../domain/menu'
import { money, type CartLine, type Product, type Selection } from '../../domain/types'
import { Dialog, DialogTitle } from '../../components/ui/Dialog'
import { Quantity } from '../../components/ui/Quantity'
import { categoryIcons } from '../../components/Media'
import { imageFrameStyle } from '../../domain/home'

export interface ProductSheetProps {
  ordering?: boolean
  product: Product
  existing?: CartLine
  maxNote?: number
  onClose(): void
  onSave(line: CartLine): boolean
}
export default function ProductSheet({
  product,
  existing,
  maxNote = MAX_NOTE,
  ordering = true,
  onClose,
  onSave,
}: ProductSheetProps) {
  const {
    watch,
    setValue,
    register,
    handleSubmit,
    formState: { errors, submitCount },
  } = useForm<Selection>({
    resolver: zodResolver(selectionFor(product)),
    defaultValues: existing ?? initialSelection(product),
  })
  const selection = watch()
  const unit = unitPrice(product, selection)
  const gallery = productGallery(product)
  const [picture, setPicture] = useState(0)
  const [failedImages, setFailedImages] = useState<string[]>([])
  const [saveError, setSaveError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const galleryImage = gallery[picture]
  const Icon = categoryIcons[product.category] || categoryIcons.copos
  const setOptions = (id: string, names: string[]) =>
    setValue('choices', { ...selection.choices, [id]: names }, { shouldValidate: submitCount > 0 })
  function submit(data: Selection) {
    if (!ordering) return
    if (!onSave({ ...data, productId: product.id }))
      setSaveError(
        'O limite é de ' + product.maxQuantity + ' unidades por combinação. Ajuste a quantidade.',
      )
  }
  const text = description(product)
  return (
    <Dialog onClose={onClose} focusCloseOnOpen>
      <form
        ref={form}
        className="product-form"
        noValidate
        onSubmit={handleSubmit(submit, () => {
          requestAnimationFrame(() =>
            form.current?.querySelector<HTMLElement>('[aria-invalid="true"] input')?.focus(),
          )
        })}
      >
        <div className="dialog-scroll">
          {galleryImage ? (
            <div className="detail-photo">
              {failedImages.includes(galleryImage.src) ? (
                <div className="detail-fallback" aria-hidden="true"><Icon size={32} strokeWidth={1.4} /></div>
              ) : <img
                src={galleryImage.src}
                srcSet={galleryImage.srcSet || undefined}
                sizes="(max-width: 620px) 100vw, 570px"
                alt={galleryImage.alt}
                style={imageFrameStyle(galleryImage.frame)}
                onError={() => setFailedImages((images) => [...images, galleryImage.src])}
              />}
              {gallery.length > 1 && (
                <div className="gallery-tabs" aria-label="Fotografias">
                  {gallery.map((img, index) => (
                    <button
                      key={img.src}
                      type="button"
                      aria-label={'Foto ' + (index + 1)}
                      aria-pressed={picture === index}
                      onClick={() => setPicture(index)}
                    >
                      {index + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="detail-fallback" aria-hidden="true">
              <Icon size={32} strokeWidth={1.4} />
            </div>
          )}
          <div className="detail-body">
            <span className="eyebrow">{categoryName(product)}</span>
            <DialogTitle className="dialog-title">{product.name}</DialogTitle>
            {text && <p className="detail-description">{text}</p>}
            {!ordering && product.description && product.ingredients.length > 0 && (
              <p className="detail-description">
                <strong>Ingredientes</strong> · {product.ingredients.join(', ')}
              </p>
            )}
            <p className="detail-price">
              {product.variants.length > 1 && !selection.variant && <small>A partir de </small>}
              {money(selection.variant ? unit : Math.min(...product.variants.map((v) => v.cents)))}
              {product.variants.length === 1 && product.variants[0].label !== 'Unidade' && (
                <small> · {product.variants[0].label}</small>
              )}
            </p>
            {!ordering && (
              <dl className="cm-information">
                {product.variants.map((v) => (
                  <div key={v.label}>
                    <dt>{v.label}</dt>
                    <dd>{money(v.cents)}</dd>
                  </div>
                ))}
                {product.groups.map((g) => (
                  <div key={g.id}>
                    <dt>{g.label}</dt>
                    <dd>
                      {g.options
                        .map((o) => o.name + (o.cents ? ' (+' + money(o.cents) + ')' : ''))
                        .join(', ')}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {ordering && product.variants.length > 1 && (
              <fieldset
                className="choice-field"
                aria-invalid={!!errors.variant}
                aria-describedby={errors.variant ? 'size-error' : undefined}
              >
                <legend>
                  Tamanho <span>Obrigatório</span>
                </legend>
                {errors.variant && (
                  <p className="form-error" id="size-error" role="alert">
                    {errors.variant.message}
                  </p>
                )}
                <div className="size-options">
                  {product.variants.map((v) => (
                    <label className="size-choice" key={v.label}>
                      <input
                        type="radio"
                        name="variant"
                        value={v.label}
                        checked={selection.variant === v.label}
                        onChange={() =>
                          setValue('variant', v.label, { shouldValidate: submitCount > 0 })
                        }
                      />
                      <span>
                        <b>{v.label}</b>
                        <small>{money(v.cents)}</small>
                        {selection.variant === v.label && <Check size={13} />}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {ordering &&
              product.groups.map((group) => {
                const values = selection.choices[group.id] ?? []
                const single = group.min === 1 && group.max === 1
                const error = errors.choices?.[group.id]?.message
                return (
                  <fieldset
                    key={group.id}
                    className="choice-field"
                    aria-invalid={!!error}
                    aria-describedby={error ? group.id + '-error' : undefined}
                  >
                    <legend>
                      {group.label} <span>{group.min ? 'Obrigatório' : 'Opcional'}</span>
                    </legend>
                    {group.id === 'sides' && (
                      <p className="choice-hint">
                        Escolha {group.min === group.max ? 'os' : 'até'} {group.max} acompanhamentos
                        incluídos.{' '}
                        <strong aria-live="polite">
                          {values.length} de {group.max} selecionados
                        </strong>
                      </p>
                    )}
                    {error && (
                      <p className="form-error" id={group.id + '-error'} role="alert">
                        {String(error)}
                      </p>
                    )}
                    <div className={'flavor-options ' + (group.id === 'extras' ? 'addon-options' : '')}>
                      {group.options.map((option) => {
                        const checked = values.includes(option.name)
                        const disabled = !single && !checked && values.length >= group.max
                        return (
                          <label
                            key={option.name}
                            className={'option-chip' + (disabled ? ' disabled' : '')}
                          >
                            <input
                              type={single ? 'radio' : 'checkbox'}
                              name={group.id}
                              value={option.name}
                              checked={checked}
                              disabled={disabled}
                              onChange={() =>
                                setOptions(
                                  group.id,
                                  single
                                    ? [option.name]
                                    : checked
                                      ? values.filter((s) => s !== option.name)
                                      : [...values, option.name],
                                )
                              }
                            />
                            <span>
                              {checked ? <Check size={14} /> : <Plus size={14} />} {option.name}
                              {option.cents > 0 && <small>+ {money(option.cents)}</small>}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>
                )
              })}
            {ordering && maxNote > 0 && (
              <div className="choice-field note-field">
                <label htmlFor="observation">
                  Observações <span>Opcional</span>
                </label>
                <textarea
                  id="observation"
                  rows={2}
                  maxLength={maxNote}
                  placeholder="Alguma observação sobre seu pedido?"
                  {...register('note')}
                />
                <small>
                  {selection.note.length}/{maxNote}
                </small>
              </div>
            )}
          </div>
        </div>
        {ordering && (
          <div className="product-actions">
            {saveError && (
              <p className="form-error" role="alert">
                {saveError}
              </p>
            )}
            <div>
              <Quantity
                value={selection.quantity}
                min={product.minQuantity}
                max={product.maxQuantity}
                onChange={(n) => setValue('quantity', n)}
              />
              <button type="submit" disabled={!product.available} className="primary-button">
                <ShoppingBag size={17} />
                <span>
                  {!product.available
                    ? 'Produto indisponível'
                    : existing
                      ? 'Salvar alterações'
                      : 'Adicionar ao carrinho'}
                </span>
                {unit > 0 && <strong aria-live="polite">{money(unit * selection.quantity)}</strong>}
              </button>
            </div>
          </div>
        )}
      </form>
    </Dialog>
  )
}
