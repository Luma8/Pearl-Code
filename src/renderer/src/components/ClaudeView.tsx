import { useEffect, useState } from 'react'
import { AtSign, ExternalLink, GitCompare, RotateCcw, Square } from 'lucide-react'
import { hint, run } from '../commands'
import { activeTab } from '../editor'
import { attempt, call, relative, useStore } from '../store'
import { killTerminal, startClaude, typeInClaude } from '../terminals'
import { ClaudeLogo } from './logos'
import { TerminalHost } from './Panel'

type State = 'looking' | 'missing' | 'running' | 'ended'

const DOCS = 'https://code.claude.com/docs'

/** O Claude Code em um terminal na barra lateral, rodando na pasta aberta. */
export function ClaudeView() {
  const id = useStore((s) => s.claudeTerminal)
  const [state, setState] = useState<State>(id !== null ? 'running' : 'looking')

  const start = async (): Promise<void> => {
    setState('looking')
    if (!(await call('claude:find'))) return setState('missing')
    setState('running')
    await startClaude()
  }

  // Abrir a área é o pedido para começar; quando o Claude termina, a área fica esperando.
  useEffect(() => {
    if (id === null && state === 'looking') attempt(start)
    if (id === null && state === 'running') setState('ended')
  }, [id])

  const mention = (): void => {
    const path = activeTab()?.path
    if (path) typeInClaude(`@${relative(path).replaceAll('\\', '/')} `)
  }
  const changes = useStore((s) => s.git?.changes.length ?? 0)
  const hasFile = useStore(() => !!activeTab()?.path)

  return (
    <>
      <header className="side-head">
        <ClaudeLogo size={15} />
        <h2>Claude</h2>
        {changes > 0 && (
          <button className="review-changes" title={hint('git.review')} onClick={() => run('git.review')}>
            <GitCompare size={13} /> Revisar {changes}
          </button>
        )}
        {id !== null && (
          <>
            <button title="Mencionar o arquivo aberto" aria-label="Mencionar o arquivo aberto" disabled={!hasFile} onClick={mention}><AtSign size={14} /></button>
            <button title="Recomeçar a conversa" aria-label="Recomeçar a conversa" onClick={() => { killTerminal(id); setState('looking') }}><RotateCcw size={14} /></button>
            <button title="Encerrar o Claude" aria-label="Encerrar o Claude" onClick={() => killTerminal(id)}><Square size={13} /></button>
          </>
        )}
      </header>
      {id !== null && <TerminalHost id={id} />}
      {id === null && state === 'looking' && <p className="note">Procurando o Claude Code…</p>}
      {id === null && state === 'missing' && (
        <div className="empty claude-empty">
          <p>O Claude Code não está instalado neste computador. Instale pelo site da Anthropic e volte aqui.</p>
          <div className="claude-buttons">
            <button className="primary" onClick={() => window.open(DOCS)}><ExternalLink size={14} /> Como instalar</button>
            <button onClick={() => attempt(start)}>Procurar de novo</button>
          </div>
        </div>
      )}
      {id === null && state === 'ended' && (
        <div className="empty">
          <p>O Claude terminou.</p>
          <button className="primary" onClick={() => attempt(start)}>Abrir de novo</button>
        </div>
      )}
    </>
  )
}
