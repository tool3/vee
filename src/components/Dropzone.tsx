import { useCallback, useRef, useState } from 'react'
import s from './Dropzone.module.scss'

export function Dropzone({
  onFiles, busy, compact,
}: {
  onFiles: (files: File[]) => void
  busy: boolean
  compact?: boolean
}) {
  const [active, setActive] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const handle = useCallback((list: FileList | null) => {
    if (!list || list.length === 0) return
    onFiles(Array.from(list))
  }, [onFiles])

  return (
    <>
      <button
        type="button"
        className={`${s.zone} ${active ? s.active : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setActive(true) }}
        onDragLeave={() => setActive(false)}
        onDrop={(e) => {
          e.preventDefault()
          setActive(false)
          handle(e.dataTransfer.files)
        }}
      >
        <div className={s.title}>
          {busy ? <span className={s.busy}>Reading files…</span>
            : compact ? 'Add more statements'
            : 'Drop your statements here'}
        </div>
        {!compact && (
          <p className={s.hint}>
            Everything is parsed in this browser tab. No upload, no server, no network
            request — you can turn off your wifi and it still works.
          </p>
        )}
        <div className={s.formats}>
          Bank of America and Apple Card · CSV, XLSX or PDF · CSV is the most accurate
        </div>
      </button>
      <input
        ref={inputRef}
        className={s.input}
        type="file"
        multiple
        accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls,.pdf,text/csv,application/pdf"
        onChange={(e) => { handle(e.target.files); e.currentTarget.value = '' }}
      />
    </>
  )
}
