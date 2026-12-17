import { Blocks, Box, ChevronRight, CircleX, TriangleAlert } from 'lucide-react'
import { run } from '../commands'
import { toggleEol } from '../editor'
import { activeIdOf, relative, useStore } from '../store'
import { Roll } from './motion'

function Crumbs() {
  const path = useStore((s) => s.tabs.find((t) => t.id === activeIdOf(s))?.path)
  useStore((s) => s.root)
  if (!path) return null
  return (
    <span className="crumbs" title={path}>
      {relative(path).split(/[\\/]/).filter(Boolean).map((part, i) => (
        <span key={`${i}${part}`} style={{ '--i': i }}>
          {i > 0 && <ChevronRight size={12} />}
          {part}
        </span>
      ))}
    </span>
  )
}

export function StatusBar() {
  const { busy, rojo, unity, unityLogs, gitBusy, problems, docInfo, cursor, reading, version, languageServers } = useStore()
  const errors = problems.filter((p) => p.severity === 'error').length
  const unityErrors = unityLogs.filter((l) => l.type === 'error').length
  const selected = cursor.selected > 0 ? ` (${cursor.selected} selecionados)` : ''
  return (
    <footer className="statusbar">
      <Crumbs />
      {gitBusy && <span role="status"><span className="shimmer">{gitBusy}</span></span>}
      {busy && <span role="status"><span className="shimmer">{busy}</span></span>}
      {!busy && Object.values(languageServers).includes('starting') && <span role="status"><span className="shimmer">Analisando o projeto…</span></span>}
      {reading && <span className="reading-tag">Modo leitura</span>}
      <span className="grow" />
      {rojo.project && (
        <button
          className="rojo"
          data-on={rojo.address ? '' : undefined}
          title={rojo.address ? `Sincronizando com o Roblox Studio em ${rojo.address}. Clique para desligar.` : 'Sincronizar com o Roblox Studio'}
          onClick={() => run('roblox.sync')}
        >
          <Blocks size={13} /> {rojo.starting ? 'Ligando…' : rojo.address ? 'Studio: ligado' : 'Studio: desligado'}
        </button>
      )}
      {unity && (
        <button
          className="rojo"
          data-on={unity.link === 'ready' ? '' : undefined}
          title={unity.link === 'ready' ? `Console do Unity ${unity.version}` : 'Abrir scripts e ver o console do Unity no Pearl Code'}
          onClick={() => run(unity.link === 'ready' ? 'unity.console' : 'unity.connect')}
        >
          <Box size={13} /> {{ ready: 'Unity', outdated: 'Unity: atualizar', none: 'Unity: conectar' }[unity.link]}
          {unityErrors > 0 && <span className="error">{unityErrors}</span>}
        </button>
      )}
      <button title="Problemas" onClick={() => run('view.problems')}>
        <CircleX size={13} className={errors ? 'error' : undefined} /> <Roll text={String(errors)} />
        <TriangleAlert size={13} className={problems.length > errors ? 'warning' : undefined} /> <Roll text={String(problems.length - errors)} />
      </button>
      {docInfo ? (
        <>
          <button title="Ir para linha" onClick={() => run('go.line')}>
            <Roll text={`Ln ${cursor.line}, Col ${cursor.col}${selected}`} />
          </button>
          <button title="Mudar recuo" onClick={() => run('editor.indent')}>{docInfo.indent}</button>
          <span>{docInfo.encoding}</span>
          <button title="Alternar fim de linha" onClick={toggleEol}><Roll text={docInfo.eol} /></button>
          <button title="Mudar linguagem" onClick={() => run('editor.language')}><Roll text={docInfo.language} /></button>
        </>
      ) : (
        <span>Pearl Code {version}</span>
      )}
    </footer>
  )
}
