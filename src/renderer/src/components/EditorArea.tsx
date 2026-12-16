import { useEffect, useRef } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { commands, menuItem, run } from '../commands'
import { activate, closeTabs, mountEditors, openFile, pin } from '../editor'
import { attempt, basename, call, dirname, relative, useStore, type Tab } from '../store'
import { openFolder, revealInTree } from '../workspace'
import { FileIcon } from './FileIcon'
import { openMenu } from './Menu'
import { Logo } from './TitleBar'

function Tabs({ tabs, activeId }: { tabs: Tab[]; activeId: string | null }) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])

  const close = (which: Tab[]) => attempt(() => closeTabs(which.map((t) => t.id)))
  return (
    <div
      ref={strip}
      className="tabs"
      role="tablist"
      onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}
      onDoubleClick={(e) => e.target === e.currentTarget && run('file.new')}
    >
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          className="tab"
          role="tab"
          tabIndex={0}
          aria-selected={tab.id === activeId}
          data-preview={tab.preview || undefined}
          data-deleted={tab.deleted || undefined}
          data-dirty={tab.dirty || undefined}
          title={tab.path ?? tab.name}
          onMouseDown={(e) => {
            if (e.button === 0) activate(tab.id)
            if (e.button === 1) e.preventDefault()
          }}
          onAuxClick={(e) => e.button === 1 && close([tab])}
          onKeyDown={(e) => e.key === 'Enter' && activate(tab.id)}
          onDoubleClick={() => pin(tab.id)}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: 'Fechar', key: 'Ctrl+W', run: () => close([tab]) },
              { label: 'Fechar as outras', disabled: tabs.length < 2, run: () => close(tabs.filter((t) => t !== tab)) },
              { label: 'Fechar as da direita', disabled: index === tabs.length - 1, run: () => close(tabs.slice(index + 1)) },
              { label: 'Fechar as salvas', run: () => close(tabs.filter((t) => !t.dirty)) },
              menuItem('tab.closeAll', 'Fechar todas'),
              ...(tab.path
                ? [
                    null,
                    { label: 'Revelar no explorador', run: () => attempt(() => revealInTree(tab.path!)) },
                    { label: 'Mostrar no Explorador do sistema', run: () => attempt(() => call('fs:reveal', tab.path!)) }
                  ]
                : [])
            ])
          }
        >
          <FileIcon name={tab.name} />
          <span className="label">{tab.name}</span>
          {tab.diff && <span className="tag">{tab.diff.staged ? 'preparado' : 'diff'}</span>}
          <button
            className="close"
            tabIndex={-1}
            aria-label={`Fechar ${tab.name}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              close([tab])
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

function Breadcrumbs({ tab }: { tab: Tab }) {
  if (!tab.path) return null
  const parts = relative(tab.path).split(/[\\/]/).filter(Boolean)
  return (
    <div className="crumbs">
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <ChevronRight size={12} />}
          {part}
        </span>
      ))}
      {tab.diff && (
        <button onClick={() => attempt(() => openFile(tab.path!))}>Abrir arquivo</button>
      )}
    </div>
  )
}

function Welcome() {
  const { root, recent } = useStore()
  const actions = root ? ['go.file', 'view.search', 'terminal.toggle', 'go.command'] : ['folder.open', 'file.open', 'file.new', 'go.command']
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1>
          <Logo size={34} />
          CodeLuma
        </h1>
        <ul className="starts">
          {actions.map((id) => (
            <li key={id}>
              <button onClick={() => run(id)}>
                <span>{commands.get(id)!.title.replace('…', '')}</span>
                <kbd>{commands.get(id)!.key}</kbd>
              </button>
            </li>
          ))}
        </ul>
        {!root && recent.length > 0 && (
          <>
            <h2>Recentes</h2>
            <ul className="recents">
              {recent.slice(0, 6).map((path) => (
                <li key={path}>
                  <button title={path} onClick={() => attempt(() => openFolder(path))}>
                    <strong>{basename(path)}</strong>
                    <span>{dirname(path)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

const formatSize = (bytes = 0): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`

export function EditorArea() {
  const { tabs, activeId, reading } = useStore()
  const code = useRef<HTMLDivElement>(null)
  const diff = useRef<HTMLDivElement>(null)
  const tab = tabs.find((t) => t.id === activeId)

  useEffect(() => mountEditors(code.current!, diff.current!), [])

  return (
    <div className="editor-area">
      {tabs.length > 0 && <Tabs tabs={tabs} activeId={activeId} />}
      {tab && <Breadcrumbs tab={tab} />}
      {tab?.deleted && <p className="banner">Este arquivo não existe mais no disco. Salve para criá-lo de novo.</p>}
      <div className="editor-stack">
        <div ref={code} className="code-host" data-shown={tab?.kind === 'text' || undefined} />
        <div ref={diff} className="code-host" data-shown={tab?.kind === 'diff' || undefined} />
        {!tab && <Welcome />}
        {tab?.kind === 'image' && (
          <figure className="image-view">
            <img src={tab.dataUrl} alt={tab.name} />
            <figcaption>{formatSize(tab.size)}</figcaption>
          </figure>
        )}
        {tab?.kind === 'binary' && (
          <div className="empty center">
            <p>{tab.name} é um arquivo binário ({formatSize(tab.size)}) e não pode ser exibido como texto.</p>
            <button className="primary" onClick={() => attempt(() => call('fs:reveal', tab.path!))}>Mostrar na pasta</button>
          </div>
        )}
      </div>
      {reading && (
        <button className="exit-reading" onClick={() => run('view.reading')}>
          Sair do modo leitura <kbd>F9</kbd>
        </button>
      )}
    </div>
  )
}
