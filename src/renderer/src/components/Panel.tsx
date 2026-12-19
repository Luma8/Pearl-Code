import { useEffect, useRef } from 'react'
import { CircleX, Eraser, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import { hint, run } from '../commands'
import { openFile } from '../editor'
import { attempt, basename, relative, set, useStore } from '../store'
import { Glider } from './motion'
import { UnityConsole } from './UnityConsole'
import { attachTerminal, killTerminal, showTerminal } from '../terminals'

export function TerminalHost({ id }: { id: number }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => attachTerminal(id, host.current!), [id])
  return <div ref={host} className="terminal-host" />
}

export function Panel() {
  const { unity, panel, panelHeight, terminals, activeTerminal, problems } = useStore()
  return (
    <section className="panel" style={{ height: panelHeight }} aria-label="Painel">
      <header>
        <div className="panel-tabs">
          <Glider />
        <button className="panel-tab" aria-pressed={panel === 'terminal'} onClick={() => attempt(showTerminal)}>Terminal</button>
        <button className="panel-tab" aria-pressed={panel === 'problems'} onClick={() => set({ panel: 'problems' })}>
          Problemas {problems.length > 0 && <span className="count">{problems.length}</span>}
        </button>
        {unity && <button className="panel-tab" aria-pressed={panel === 'unity'} onClick={() => set({ panel: 'unity' })}>Unity</button>}
        </div>
        <span className="grow" />
        {panel === 'unity' && (
          <button className="icon" title="Limpar console" aria-label="Limpar console" onClick={() => set({ unityLogs: [] })}><Eraser size={14} /></button>
        )}
        {panel === 'terminal' && (
          <>
            {terminals.length > 1 && (
              <div className="term-tabs">
                {terminals.map((t, i) => (
                  <button key={t.id} aria-pressed={t.id === activeTerminal} onClick={() => set({ activeTerminal: t.id })}>
                    {i + 1}: {t.title}
                  </button>
                ))}
              </div>
            )}
            <button className="icon" title={hint('terminal.new')} aria-label="Novo terminal" onClick={() => run('terminal.new')}><Plus size={15} /></button>
            <button className="icon" title="Encerrar terminal" aria-label="Encerrar terminal" onClick={() => activeTerminal !== null && killTerminal(activeTerminal)}><Trash2 size={14} /></button>
          </>
        )}
        <button className="icon" title="Fechar painel" aria-label="Fechar painel" onClick={() => set({ panel: null })}><X size={15} /></button>
      </header>
      {panel === 'terminal' && activeTerminal !== null && <TerminalHost id={activeTerminal} />}
      {panel === 'unity' && <UnityConsole />}
      {panel === 'problems' && (
        <div className="problems">
          {!problems.length && <p className="note">Nenhum problema nos arquivos abertos.</p>}
          {problems.map((p, i) => (
            <button key={i} onClick={() => attempt(() => openFile(p.path, { at: p }))}>
              {p.severity === 'error' ? <CircleX size={14} className="error" /> : <TriangleAlert size={14} className="warning" />}
              <span className="label">{p.message}</span>
              <span className="dir" title={relative(p.path)}>{basename(p.path)}:{p.line}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
