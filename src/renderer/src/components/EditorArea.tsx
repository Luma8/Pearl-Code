import { Fragment, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { ChevronRight, Columns2, X } from 'lucide-react'
import { commands, hint, run } from '../commands'
import { activate, closeTabs, focusGroup, mountPane, moveTab, openFile, pin, resizeGroup, split, type Side } from '../editor'
import { attempt, basename, call, dirname, relative, useStore, type Group, type Tab } from '../store'
import { openFolder, revealInTree } from '../workspace'
import { FileIcon } from './FileIcon'
import { openMenu } from './Menu'
import { Resizer } from './Resizer'
import { Logo } from './TitleBar'

const TAB = 'application/x-luma-tab'
/** Arquivo arrastado da árvore. */
const FILE = 'application/x-luma'
const carries = (e: DragEvent | globalThis.DragEvent): boolean => !!e.dataTransfer?.types.some((t) => t === TAB || t === FILE)

/** Solta uma aba ou um arquivo da árvore em uma divisão. */
function dropOn(e: DragEvent, group: number, to: { index?: number; side?: Side }): void {
  e.preventDefault()
  e.stopPropagation()
  const path = e.dataTransfer.getData(FILE)
  const tab = e.dataTransfer.getData(TAB)
  if (tab) {
    const { id, from } = JSON.parse(tab) as { id: string; from: number }
    moveTab(id, from, group, to)
  } else if (path) {
    focusGroup(group)
    attempt(() => openFile(path, { side: to.side }))
  }
}

function Tabs({ group, tabs }: { group: Group; tabs: Tab[] }) {
  const { activeId } = group
  const [dropAt, setDropAt] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])

  const close = (which: Tab[]) => attempt(() => closeTabs(which.map((t) => t.id), group.id))
  return (
    <div
      ref={strip}
      className="tabs"
      role="tablist"
      onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}
      onDoubleClick={(e) => e.target === e.currentTarget && run('file.new')}
      onDragOver={(e) => {
        if (!carries(e)) return
        e.preventDefault()
        const boxes = [...e.currentTarget.querySelectorAll('.tab')].map((t) => t.getBoundingClientRect())
        const before = boxes.findIndex((box) => e.clientX < box.left + box.width / 2)
        setDropAt(before < 0 ? tabs.length : before)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropAt(null)}
      onDrop={(e) => {
        setDropAt(null)
        dropOn(e, group.id, { index: dropAt ?? undefined })
      }}
    >
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          className="tab"
          role="tab"
          tabIndex={0}
          aria-selected={tab.id === activeId}
          data-preview={tab.id === group.preview || undefined}
          data-drop={dropAt === index ? 'before' : dropAt === tabs.length && index === tabs.length - 1 ? 'after' : undefined}
          draggable
          onDragStart={(e) => e.dataTransfer.setData(TAB, JSON.stringify({ id: tab.id, from: group.id }))}
          data-deleted={tab.deleted || undefined}
          data-dirty={tab.dirty || undefined}
          title={tab.path ?? tab.name}
          onMouseDown={(e) => {
            if (e.button === 0) activate(tab.id, group.id)
            if (e.button === 1) e.preventDefault()
          }}
          onAuxClick={(e) => e.button === 1 && close([tab])}
          onKeyDown={(e) => e.key === 'Enter' && activate(tab.id, group.id)}
          onDoubleClick={() => pin(tab.id)}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: 'Fechar', key: 'Ctrl+W', run: () => close([tab]) },
              { label: 'Fechar as outras', disabled: tabs.length < 2, run: () => close(tabs.filter((t) => t !== tab)) },
              { label: 'Fechar as da direita', disabled: index === tabs.length - 1, run: () => close(tabs.slice(index + 1)) },
              { label: 'Fechar as salvas', run: () => close(tabs.filter((t) => !t.dirty)) },
              { label: 'Fechar todas', run: () => close(tabs) },
              null,
              { label: 'Dividir à direita', key: commands.get('view.split')!.key, run: () => split(tab.id, group.id) },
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

/** Enquanto algo é arrastado, cobre o editor (que trataria o arquivo como texto) e mostra onde vai cair. */
function DropZone({ group }: { group: number }) {
  const [side, setSide] = useState<Side | 'center' | null>(null)
  return (
    <div
      className="drop-zone"
      data-side={side ?? undefined}
      onDragOver={(e) => {
        e.preventDefault()
        const box = e.currentTarget.getBoundingClientRect()
        const at = (e.clientX - box.left) / box.width
        setSide(at < 0.25 ? 'left' : at > 0.75 ? 'right' : 'center')
      }}
      onDragLeave={() => setSide(null)}
      onDrop={(e) => dropOn(e, group, side === 'left' || side === 'right' ? { side } : {})}
    />
  )
}

function GroupView({ group, active, dragging }: { group: Group; active: boolean; dragging: boolean }) {
  const all = useStore((s) => s.tabs)
  const code = useRef<HTMLDivElement>(null)
  const diff = useRef<HTMLDivElement>(null)
  const tabs = group.tabs.flatMap((id) => all.find((t) => t.id === id) ?? [])
  const tab = tabs.find((t) => t.id === group.activeId)

  // Antes de pintar, para o editor já existir quando o foco chegar.
  useLayoutEffect(() => mountPane(group.id, code.current!, diff.current!), [group.id])

  return (
    <section
      className="group"
      aria-label="Divisão do editor"
      data-active={active || undefined}
      style={{ flexGrow: group.size }}
      onPointerDownCapture={() => focusGroup(group.id)}
    >
      {tabs.length > 0 && (
        <div className="tabs-row">
          <Tabs group={group} tabs={tabs} />
          <button className="split" title={hint('view.split')} aria-label="Dividir editor" onClick={() => split(undefined, group.id)}>
            <Columns2 size={16} strokeWidth={1.6} />
          </button>
        </div>
      )}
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
        {dragging && <DropZone group={group.id} />}
      </div>
    </section>
  )
}

export function EditorArea() {
  const groups = useStore((s) => s.groups)
  const activeGroup = useStore((s) => s.activeGroup)
  const reading = useStore((s) => s.reading)
  const area = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    // Mudar a página durante o próprio dragstart faz o navegador cancelar o arraste.
    const start = (e: globalThis.DragEvent) => carries(e) && setTimeout(() => setDragging(true))
    const end = () => setTimeout(() => setDragging(false))
    document.addEventListener('dragstart', start)
    document.addEventListener('dragend', end)
    // Ao soltar, a aba arrastada pode sumir da página, e aí o dragend não chega.
    document.addEventListener('drop', end, true)
    return () => {
      document.removeEventListener('dragstart', start)
      document.removeEventListener('dragend', end)
      document.removeEventListener('drop', end, true)
    }
  }, [])

  return (
    <div ref={area} className="editor-area">
      {groups.map((group, i) => {
        const previous = groups[i - 1]
        const total = previous ? previous.size + group.size : 0
        const min = Math.min(150, total / 3)
        return (
          <Fragment key={group.id}>
            {previous && (
              <Resizer
                axis="x"
                value={previous.size}
                min={min}
                max={total - min}
                unit={() => 1000 / area.current!.clientWidth}
                onChange={(size) => resizeGroup(i - 1, size)}
              />
            )}
            <GroupView group={group} active={group.id === activeGroup} dragging={dragging} />
          </Fragment>
        )
      })}
      {reading && (
        <button className="exit-reading" onClick={() => run('view.reading')}>
          Sair do modo leitura <kbd>F9</kbd>
        </button>
      )}
    </div>
  )
}
