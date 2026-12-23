import { Fragment, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { AppWindow, Columns2, CopyX, GitCompare, X } from 'lucide-react'
import { commands, hint, run } from '../commands'
import { activate, closeTabs, focusGroup, mountPane, moveTab, openFile, pin, resizeGroup, split, type Side } from '../editor'
import { attempt, basename, call, dirname, useStore, type Group, type Tab } from '../store'
import { openFolder, revealInTree } from '../workspace'
import portrait from '../assets/pearl.webp'
import { FileIcon } from './FileIcon'
import { openMenu } from './Menu'
import { Glider, Typewriter } from './motion'
import { Resizer } from './Resizer'
import { ReviewView } from './ReviewView'
import { ScreenView } from './ScreenView'

const TAB = 'application/x-pearl-tab'
/** Arquivo arrastado da árvore. */
const FILE = 'application/x-pearl'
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
    attempt(() => openFile(path, { side: to.side, here: true }))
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
      <Glider />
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
          title={tab.path ?? tab.screen ?? tab.name}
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
          {tab.kind === 'review' ? <GitCompare size={15} className="review-icon" /> : <FileIcon name={tab.name} />}
          <span className="label">{tab.name}</span>
          {tab.screen && <span className="tag">tela</span>}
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

const tips = [
  'Ctrl+P acha qualquer arquivo do projeto.',
  'F12 vai até a definição, e Alt+← volta.',
  'Arraste uma aba até a borda para dividir o editor.',
  'Ctrl+T procura funções e classes pelo nome.',
  'F9 esconde tudo e deixa só o código.',
  'F2 renomeia no projeto inteiro.'
]

function Welcome() {
  const { root, recent } = useStore()
  const actions = root ? ['go.file', 'view.search', 'terminal.toggle', 'go.command'] : ['folder.open', 'file.open', 'file.new', 'go.command']
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="portrait"><img src={portrait} alt="Moça com Brinco de Pérola, de Johannes Vermeer" draggable={false} /></div>
        <h1 aria-label="Pearl Code">
          <span className="letters" aria-hidden="true">
            {[...'Pearl Code'].map((letter, i) => (
              <span key={i} className={i > 5 ? 'lit' : undefined} style={{ '--i': i }}>{letter}</span>
            ))}
          </span>
        </h1>
        <p className="tip" aria-hidden="true"><Typewriter lines={tips} /></p>
        <ul>
          {actions.map((id, i) => (
            <li key={id} style={{ '--i': i }}>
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
              {recent.slice(0, 6).map((path, i) => (
                <li key={path} style={{ '--i': i + 4 }}>
                  <button title={path} onClick={() => attempt(() => openFolder(path))}>
                    <strong>{basename(path)}</strong>
                    <span className="dir">{dirname(path)}</span>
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
      // Mexer na tela não tira o código de uso: salvar e ir para linha continuam valendo para ele.
      onPointerDownCapture={(e) => !(e.target as HTMLElement).closest('.screen-view') && focusGroup(group.id)}
    >
      {tabs.length > 0 && (
        <div className="tabs-row">
          <Tabs group={group} tabs={tabs} />
          {tab?.path && /\.(uxml|uss)$/i.test(tab.path) && (
            <button
              className="split"
              title={hint('unity.screen')}
              aria-label="Ver a tela"
              onClick={() => {
                focusGroup(group.id)
                run('unity.screen')
              }}
            >
              <AppWindow size={16} strokeWidth={1.6} />
            </button>
          )}
          <button className="split" title={hint('view.split')} aria-label="Dividir editor" onClick={() => split(undefined, group.id)}>
            <Columns2 size={16} strokeWidth={1.6} />
          </button>
          <button className="split" title="Fechar todas as abas" aria-label="Fechar todas as abas" onClick={() => attempt(() => closeTabs(group.tabs, group.id))}>
            <CopyX size={16} strokeWidth={1.6} />
          </button>
        </div>
      )}
      {tab?.diff && (
        <div className="diff-bar">
          <span className="label">{tab.diff.staged ? 'Preparado para o commit' : 'Comparação com a última versão'}</span>
          <button onClick={() => attempt(() => openFile(tab.path!))}>Abrir arquivo</button>
        </div>
      )}
      {tab?.deleted && <p className="banner">Este arquivo não existe mais no disco. Salve para criá-lo de novo.</p>}
      <div className="editor-stack">
        <div ref={code} className="code-host" data-shown={tab?.kind === 'text' || undefined} />
        <div ref={diff} className="code-host" data-shown={tab?.kind === 'diff' || undefined} />
        {!tab && <Welcome />}
        {tab?.screen && <ScreenView key={tab.screen} path={tab.screen} group={group.id} />}
        {tab?.kind === 'review' && <ReviewView />}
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
