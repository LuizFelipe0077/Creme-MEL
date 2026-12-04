import { Minus, Plus } from 'lucide-react'
export function Quantity({
  value,
  onChange,
  min = 1,
  max = 99,
  label = 'Quantidade',
}: {
  value: number
  onChange(n: number): void
  min?: number
  max?: number
  label?: string
}) {
  return (
    <div className="quantity" role="group" aria-label={label}>
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        aria-label={'Diminuir ' + label.toLowerCase()}
      >
        <Minus size={16} />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        aria-label={'Aumentar ' + label.toLowerCase()}
      >
        <Plus size={16} />
      </button>
    </div>
  )
}
