import { useEffect, useState } from 'react'
import { CircleX, ExternalLink, FilePlus2, PackageCheck, PackagePlus, RefreshCw, SquareTerminal, TriangleAlert } from 'lucide-react'
import { run } from '../commands'
import { openFile, openScreen } from '../editor'
import { attempt, basename, call, notify, relative, set, useStore } from '../store'
import { projectScreens } from '../uitk/files'
import { FileIcon } from './FileIcon'
import { UnityLogo } from './logos'

const LINK = {
  ready: { label: 'Conectado', detail: 'O Unity abre os scripts aqui e manda o console para o Pearl Code.' },
  outdated: { label: 'Precisa atualizar', detail: 'O pacote do Pearl Code dentro do projeto é de uma versão anterior.' },
  none: { label: 'Não conectado', detail: 'Conecte para o Unity abrir os scripts aqui e mandar o console.' }
}

/** As telas do UI Toolkit do projeto, lidas uma vez por pasta. */
function useScreens(root: string | null): string[] | null {
  const [screens, setScreens] = useState<string[] | null>(null)
  useEffect(() => {
    let live = true
    setScreens(null)
    projectScreens()
      .then((list) => live && setScreens(list.map((s) => s.path).sort((a, b) => basename(a).localeCompare(basename(b)))))
      .catch(() => live && setScreens([]))
    return () => {
      live = false
    }
  }, [root])
  return screens
}

export function UnityView() {
  const { unity, unityLogs, root } = useStore()
  const screens = useScreens(unity ? root : null)
  if (!unity)
    return (
      <>
        <header className="side-head"><h2>Unity</h2></header>
        <div className="empty">
          <p>Abra a pasta de um projeto Unity, a que tem Assets e ProjectSettings.</p>
          <button className="primary" onClick={() => run('folder.open')}>Abrir pasta</button>
        </div>
      </>
    )

  const errors = unityLogs.filter((l) => l.type === 'error')
  const warnings = unityLogs.filter((l) => l.type === 'warning').length
  const link = LINK[unity.link]
  const recent = errors.slice(-5).reverse()
  return (
    <>
      <header className="side-head"><h2>Unity</h2></header>
      <div className="unity-view">
        <div className="u-card" data-link={unity.link}>
          <UnityLogo size={28} />
          <div>
            <strong>Unity {unity.version}</strong>
            <span className="u-link" title={link.detail}><i /> {link.label}</span>
          </div>
        </div>

        <div className="u-actions">
          <button
            onClick={() =>
              attempt(async () => {
                await call('unity:openEditor')
                notify(`Abrindo o projeto no Unity ${unity.version}…`)
              })
            }
          >
            <ExternalLink size={15} /> <span>Abrir no Unity</span>
          </button>
          {unity.link !== 'ready' && (
            <button onClick={() => run('unity.connect')}>
              {unity.link === 'none' ? <PackagePlus size={15} /> : <RefreshCw size={15} />}
              <span>{unity.link === 'none' ? 'Conectar este projeto' : 'Atualizar o pacote'}</span>
            </button>
          )}
          <button onClick={() => run('unity.script')}>
            <FilePlus2 size={15} /> <span>Novo script</span>
          </button>
          <button onClick={() => set({ panel: 'unity', reading: false })}>
            <SquareTerminal size={15} /> <span>Console</span>
            {errors.length > 0 && <b className="error"><CircleX size={12} /> {errors.length}</b>}
            {warnings > 0 && <b className="warning"><TriangleAlert size={12} /> {warnings}</b>}
          </button>
        </div>

        {unity.link === 'ready' && (
          <section className="u-section">
            <h3>Erros recentes</h3>
            {!recent.length && <p className="note"><PackageCheck size={14} /> Nenhum erro no console.</p>}
            {recent.map((log) => (
              <button key={log.id} className="u-row" title={log.message} onClick={() => log.at ? attempt(() => openFile(log.at!.path, { at: log.at! })) : set({ panel: 'unity' })}>
                <CircleX size={14} className="error" />
                <span className="label">{log.message.split('\n')[0]}</span>
                {log.at && <span className="dir">{basename(log.at.path)}:{log.at.line}</span>}
              </button>
            ))}
          </section>
        )}

        <section className="u-section">
          <h3>Telas do UI Toolkit {screens && screens.length > 0 && <span className="count">{screens.length}</span>}</h3>
          {!screens && <p className="note">Procurando…</p>}
          {screens?.length === 0 && <p className="note">Nenhum arquivo .uxml neste projeto.</p>}
          {screens?.map((path) => (
            <button key={path} className="u-row" title={`Ver a tela de ${relative(path)}`} onClick={() => attempt(() => openScreen(path))}>
              <FileIcon name={path} />
              <span className="label">{basename(path).replace(/\.uxml$/i, '')}</span>
              <span className="dir">{relative(path).replace(/[\\/][^\\/]*$/, '')}</span>
            </button>
          ))}
        </section>
      </div>
    </>
  )
}
