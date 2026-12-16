import { CircleX, GitBranch, TriangleAlert } from 'lucide-react'
import { run } from '../commands'
import { toggleEol } from '../editor'
import { useStore } from '../store'

export function StatusBar() {
  const { git, gitBusy, problems, docInfo, cursor, reading, version, languageServers } = useStore()
  const errors = problems.filter((p) => p.severity === 'error').length
  return (
    <footer className="statusbar">
      {git && (
        <button title="Trocar ou criar branch" onClick={() => run('git.branch')}>
          <GitBranch size={13} />
          {git.branch}
          {git.ahead > 0 && ` ↑${git.ahead}`}
          {git.behind > 0 && ` ↓${git.behind}`}
        </button>
      )}
      {gitBusy && <span role="status">{gitBusy}</span>}
      <button title="Problemas" onClick={() => run('view.problems')}>
        <CircleX size={13} /> {errors}
        <TriangleAlert size={13} /> {problems.length - errors}
      </button>
      {Object.values(languageServers).includes('starting') && <span role="status">Analisando o projeto…</span>}
      {reading && <span className="reading-tag">Modo leitura</span>}
      <span className="grow" />
      {docInfo ? (
        <>
          <button title="Ir para linha" onClick={() => run('go.line')}>
            Ln {cursor.line}, Col {cursor.col}
            {cursor.selected > 0 && ` (${cursor.selected} selecionados)`}
          </button>
          <button title="Mudar recuo" onClick={() => run('editor.indent')}>{docInfo.indent}</button>
          <span>{docInfo.encoding}</span>
          <button title="Alternar fim de linha" onClick={toggleEol}>{docInfo.eol}</button>
          <button title="Mudar linguagem" onClick={() => run('editor.language')}>{docInfo.language}</button>
        </>
      ) : (
        <span>CodeLuma {version}</span>
      )}
    </footer>
  )
}
