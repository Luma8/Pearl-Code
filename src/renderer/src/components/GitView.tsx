import { ArrowDown, ArrowUp, FileInput, GitBranch, GitCompare, Minus, Plus, Undo2 } from 'lucide-react'
import type { GitChange } from '../../../shared/types'
import { hint, run } from '../commands'
import { openDiff, openFile } from '../editor'
import { activeIdOf, attempt, basename, set, useStore } from '../store'
import { gitDiscard, gitStage, gitUnstage } from '../workspace'
import { FileIcon } from './FileIcon'

const STATUS: Record<string, string> = {
  M: 'Modificado',
  A: 'Adicionado',
  D: 'Apagado',
  R: 'Renomeado',
  T: 'Tipo alterado',
  U: 'Novo, ainda não rastreado',
  C: 'Em conflito'
}

function Section({ title, items, staged }: { title: string; items: GitChange[]; staged: boolean }) {
  const activeId = useStore(activeIdOf)
  if (!items.length) return null
  return (
    <section className="changes">
      <header>
        <h3>{title}</h3>
        <span className="count">{items.length}</span>
        <span className="actions">
          {staged ? (
            <button title="Retirar tudo do commit" aria-label="Retirar tudo do commit" onClick={() => attempt(() => gitUnstage(items))}><Minus size={14} /></button>
          ) : (
            <>
              <button title="Descartar tudo" aria-label="Descartar tudo" onClick={() => attempt(() => gitDiscard(items))}><Undo2 size={14} /></button>
              <button title="Preparar tudo" aria-label="Preparar tudo" onClick={() => attempt(() => gitStage(items))}><Plus size={14} /></button>
            </>
          )}
        </span>
      </header>
      {items.map((item) => (
        <div key={item.rel} className="change" data-git={item.status} aria-current={activeId === `diff:${staged ? 'staged' : 'changes'}:${item.rel}` || undefined}>
          <button className="change-main" title={`${item.rel} · ${STATUS[item.status] ?? item.status}`} onClick={() => attempt(() => openDiff(item, staged))}>
            <FileIcon name={item.rel} />
            <span className="label">{basename(item.rel)}</span>
            <span className="dir">{item.rel.includes('/') ? item.rel.replace(/\/[^/]*$/, '') : ''}</span>
          </button>
          <span className="actions">
            {item.status !== 'D' && (
              <button title="Abrir arquivo" aria-label={`Abrir ${item.rel}`} onClick={() => attempt(() => openFile(item.path))}><FileInput size={14} /></button>
            )}
            {staged ? (
              <button title="Retirar do commit" aria-label={`Retirar ${item.rel} do commit`} onClick={() => attempt(() => gitUnstage([item]))}><Minus size={14} /></button>
            ) : (
              <>
                <button title="Descartar alterações" aria-label={`Descartar alterações em ${item.rel}`} onClick={() => attempt(() => gitDiscard([item]))}><Undo2 size={14} /></button>
                <button title="Preparar para o commit" aria-label={`Preparar ${item.rel}`} onClick={() => attempt(() => gitStage([item]))}><Plus size={14} /></button>
              </>
            )}
          </span>
          <span className="mark">{item.status}</span>
        </div>
      ))}
    </section>
  )
}

export function GitView() {
  const { root, git, commitMessage, gitBusy } = useStore()
  if (!root || !git)
    return (
      <>
        <header className="side-head"><h2>Controle de versão</h2></header>
        <div className="empty">
          <p>{root ? 'Esta pasta ainda não é um repositório Git.' : 'Abra uma pasta para usar o Git.'}</p>
          <button className="primary" onClick={() => run(root ? 'git.init' : 'folder.open')}>{root ? 'Criar repositório' : 'Abrir pasta'}</button>
        </div>
      </>
    )

  const total = git.staged.length + git.changes.length
  return (
    <>
      <header className="side-head">
        <h2>Controle de versão</h2>
        <button title={hint('git.review')} aria-label="Revisar mudanças" onClick={() => run('git.review')}><GitCompare size={15} /></button>
      </header>
      <div className="git-top">
        <div className="branch-row">
          <button className="branch" title="Trocar ou criar branch" onClick={() => run('git.branch')}>
            <GitBranch size={14} />
            <span className="label">{git.branch}</span>
          </button>
          <button title="Receber (pull)" disabled={!git.upstream || !!gitBusy} onClick={() => run('git.pull')}><ArrowDown size={14} />{git.behind || ''}</button>
          <button title="Enviar (push)" disabled={!git.hasCommits || !!gitBusy} onClick={() => run('git.push')}><ArrowUp size={14} />{git.ahead || ''}</button>
        </div>
        <textarea
          data-autofocus="git"
          aria-label="Mensagem do commit"
          placeholder="Mensagem do commit"
          rows={3}
          value={commitMessage}
          onChange={(e) => set({ commitMessage: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) run('git.commit')
          }}
        />
        <button className="primary" title="Ctrl+Enter no campo de mensagem" disabled={!total || !commitMessage.trim() || !!gitBusy} onClick={() => run('git.commit')}>
          {gitBusy ?? (git.staged.length ? `Commitar ${git.staged.length} ${git.staged.length === 1 ? 'arquivo' : 'arquivos'}` : 'Commitar tudo')}
        </button>
      </div>
      <div className="change-list">
        {!total && <p className="note">Nenhuma alteração desde o último commit.</p>}
        <Section title="Preparados" items={git.staged} staged />
        <Section title="Alterações" items={git.changes} staged={false} />
      </div>
    </>
  )
}
