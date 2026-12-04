import { Info } from 'lucide-react'
export interface Notice {
  title: string
  message: string
}
export function ConsultationNotice({ notice }: { notice: Notice }) {
  if (!notice.title && !notice.message) return null
  return (
    <div className="cm-table-service">
      <Info size={16} aria-hidden="true" />
      <div>
        {notice.title && <strong>{notice.title}</strong>}
        {notice.message && <p>{notice.message}</p>}
      </div>
    </div>
  )
}
