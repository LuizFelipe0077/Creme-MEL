import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, Star } from 'lucide-react'
import { inDocumentOrder, type PrintCatalog, type PrintSelection } from './catalog'

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]
}

function Check({ name, checked, mixed, change }: {
  name: string; checked: boolean; mixed?: boolean; change(): void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!mixed }, [mixed])
  return <input ref={ref} type="checkbox" aria-label={name} checked={checked} onChange={change} />
}

function OrderButtons({ name, index, count, move }: {
  name: string; index: number; count: number; move(offset: number): void
}) {
  return (
    <span className="pm-order-buttons">
      <button type="button" className="adm-icon" title={'Subir ' + name} aria-label={'Subir ' + name}
        disabled={index === 0} onClick={() => move(-1)}><ArrowUp size={15} /></button>
      <button type="button" className="adm-icon" title={'Descer ' + name} aria-label={'Descer ' + name}
        disabled={index === count - 1} onClick={() => move(1)}><ArrowDown size={15} /></button>
    </span>
  )
}

export default function ContentPicker({ catalog, selection, setSelection }: {
  catalog: PrintCatalog; selection: PrintSelection; setSelection: Dispatch<SetStateAction<PrintSelection>>
}) {
  const listId = useId()
  const [expanded, setExpanded] = useState<string[]>([])
  const categories = inDocumentOrder(catalog.categories, selection.categoryOrder)
  const eligible = catalog.products.filter(p => selection.includeUnavailable || p.available)

  function move(key: 'categoryOrder' | 'productOrder', group: string[], index: number, by: number) {
    const ids = [...group]
    ids.splice(index + by, 0, ...ids.splice(index, 1))
    setSelection(previous => ({
      ...previous,
      [key]: [...previous[key].filter(id => !group.includes(id)), ...ids],
    }))
  }
  return (
    <div className="pm-controls">
      <h3>Conteúdo do cardápio</h3>
      <label className="adm-check"><input type="checkbox" checked={selection.includeUnavailable}
        onChange={e => setSelection({ ...selection, includeUnavailable: e.target.checked })} />
        Incluir produtos temporariamente indisponíveis</label>
      <div className="pm-row">
        <button type="button" className="adm-btn subtle" onClick={() => setSelection({
          ...selection, excludedCategories: [], excludedProducts: [],
        })}>Selecionar todas</button>
        <button type="button" className="adm-btn" onClick={() => setSelection({
          ...selection, excludedCategories: categories.map(c => c.id),
        })}>Desmarcar todas</button>
      </div>
      {categories.filter(c => eligible.some(p => p.category === c.id)).map((category, index, visibleCategories) => {
        const products = inDocumentOrder(eligible.filter(p => p.category === category.id), selection.productOrder)
        const enabled = !selection.excludedCategories.includes(category.id)
        const count = enabled ? products.filter(p => !selection.excludedProducts.includes(p.id)).length : 0
        const all = count === products.length
        const productIds = products.map(p => p.id)
        const open = expanded.includes(category.id)
        const productListId = listId + '-' + category.id
        return (
          <div className="pm-category" key={category.id}>
            <div className="pm-category-heading">
              <Check name={'Selecionar categoria ' + category.name} checked={all} mixed={count > 0 && !all}
                change={() => setSelection(all ? {
                  ...selection, excludedCategories: [...selection.excludedCategories, category.id],
                } : {
                  ...selection, excludedCategories: selection.excludedCategories.filter(id => id !== category.id),
                  excludedProducts: selection.excludedProducts.filter(id => !productIds.includes(id)),
                })} />
              <button type="button" className="pm-category-toggle" aria-expanded={open} aria-controls={productListId}
                onClick={() => setExpanded(previous => toggle(previous, category.id))}>
                <ChevronRight size={15} aria-hidden="true" />
                <span>{category.name} <small>{count}/{products.length}</small></span>
              </button>
              <OrderButtons name={category.name} index={index} count={visibleCategories.length}
                move={by => move('categoryOrder', visibleCategories.map(c => c.id), index, by)} />
            </div>
            <div className="pm-product-list" id={productListId} hidden={!open}>
              {products.map((product, i) => (
                <div key={product.id} className="pm-product">
                  <label className="adm-check">
                    <input type="checkbox" checked={enabled && !selection.excludedProducts.includes(product.id)}
                      onChange={() => {
                        if (enabled) setSelection({ ...selection, excludedProducts: toggle(selection.excludedProducts, product.id) })
                        else setSelection({
                          ...selection, excludedCategories: selection.excludedCategories.filter(id => id !== category.id),
                          excludedProducts: [...selection.excludedProducts.filter(id => !productIds.includes(id)), ...productIds.filter(id => id !== product.id)],
                        })
                      }} />
                    <span>{product.name}{!product.available && <small>Temporariamente indisponível</small>}</span>
                  </label>
                  <div className="pm-item-tools">
                    <button type="button" className="adm-icon" aria-label={'Destacar ' + product.name} title="Destaque visual"
                      aria-pressed={selection.featured.includes(product.id)}
                      onClick={() => setSelection({ ...selection, featured: toggle(selection.featured, product.id) })}>
                      <Star size={15} fill={selection.featured.includes(product.id) ? 'currentColor' : 'none'} />
                    </button>
                    <OrderButtons name={product.name} index={i} count={products.length}
                      move={by => move('productOrder', productIds, i, by)} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })}
      {!eligible.length && <p>Nenhum produto disponível com o filtro selecionado.</p>}
    </div>
  )
}
