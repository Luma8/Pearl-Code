import { useEffect, useRef, useState } from 'react'
import { ChevronRight, CircleX, Info, Lightbulb, TriangleAlert } from 'lucide-react'
import { openFile } from '../editor'
import { attempt, basename, relative, useStore } from '../store'
import { helpFor, type LogEntry } from '../unity'

const ICONS = { error: CircleX, warning: TriangleAlert, log: Info }
type Kind = keyof typeof ICONS
const LABELS: Record<Kind, string> = { error: 'Erros', warning: 'Avisos', log: 'Mensagens' }

function Row({ log }: { log: LogEntry }) {
  const [open, setOpen] = useState(false)
  const Icon = ICONS[log.type as Kind]
  const help = helpFor(log)
  const { at } = log
  const [first] = log.message.split('\n')
  const details = `${log.message === first ? '' : `${log.message}\n\n`}${log.stack.trim()}`
  return (
    <div className="log-item">
      <div className="log-row">
        <button className="icon" aria-label="Detalhes" aria-expanded={open} disabled={!details} onClick={() => setOpen(!open)}>
          <ChevronRight size={13} />
        </button>
        <button className="log-main" onClick={() => (at ? attempt(() => openFile(at.path, { at })) : setOpen(!open))}>
          <Icon size={14} className={log.type} />
          <span className="label">{first}</span>
          {log.count > 1 && <span className="count">{log.count}</span>}
          {at && <span className="dir" title={relative(at.path)}>{basename(at.path)}:{at.line}</span>}
        </button>
      </div>
      {help && <p className="log-help"><Lightbulb size={13} /> {help}</p>}
      {open && details && <pre>{details}</pre>}
    </div>
  )
}

export function UnityConsole() {
  const logs = useStore((s) => s.unityLogs)
  const link = useStore((s) => s.unity?.link)
  const [hidden, setHidden] = useState<Kind[]>([])
  const list = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)

  // Acompanha as mensagens novas, a não ser que a pessoa tenha subido para ler.
  useEffect(() => {
    if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [logs])

  return (
    <div className="unity">
      <div className="log-filters">
        {(Object.keys(LABELS) as Kind[]).map((kind) => (
          <button
            key={kind}
            aria-pressed={!hidden.includes(kind)}
            onClick={() => setHidden(hidden.includes(kind) ? hidden.filter((k) => k !== kind) : [...hidden, kind])}
          >
            {LABELS[kind]} {logs.filter((l) => l.type === kind).length}
          </button>
        ))}
      </div>
      <div
        ref={list}
        className="logs"
        onScroll={({ currentTarget: e }) => (atEnd.current = e.scrollHeight - e.scrollTop - e.clientHeight < 24)}
      >
        {!logs.length && (
          <p className="note">
            {link === 'none' ? 'Conecte o projeto para ver aqui o console do Unity.' : 'Nenhuma mensagem do Unity por enquanto.'}
          </p>
        )}
        {logs.filter((l) => !hidden.includes(l.type as Kind)).map((log) => <Row key={log.id} log={log} />)}
      </div>
    </div>
  )
}
