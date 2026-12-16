import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, ChevronsDownUp, FilePlus, Folder, FolderOpen, FolderPlus, RotateCw } from 'lucide-react'
import type { DirEntry } from '../../../shared/types'
import { run } from '../commands'
import { openFile } from '../editor'
import { attempt, basename, call, dirname, notify, relative, set, useStore } from '../store'
import { collapse, collapseAll, expand, finishEdit, moveInto, refreshAll, startCreate, trashItem } from '../workspace'
import { FileIcon } from './FileIcon'
import { openMenu } from './Menu'

const ROW = 26

type Row = { depth: number } & ({ entry: DirEntry; input?: undefined } | { input: 'file' | 'dir'; entry?: undefined })

function NameInput({ initial = '' }: { initial?: string }) {
  const done = useRef(false)
  const finish = (value: string) => {
    if (done.current) return
    done.current = true
    attempt(() => finishEdit(value))
  }
  return (
    <input
      className="name-input"
      aria-label="Nome"
      defaultValue={initial}
      spellCheck={false}
      ref={(input) => {
        if (!input || document.activeElement === input) return
        input.focus()
        // Renomear costuma mudar o nome, não a extensão.
        const dot = initial.lastIndexOf('.')
        input.setSelectionRange(0, dot > 0 ? dot : initial.length)
      }}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(e.currentTarget.value)
        if (e.key === 'Escape') finish('')
      }}
    />
  )
}

export function Explorer() {
  const { root, tree, expanded, selected, editing, git } = useStore()
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 800 })
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  // Só anima enquanto uma pasta abre ou fecha; rolar a árvore não deve mexer nas linhas.
  const [settled, setSettled] = useState(expanded)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(expanded), 260)
    return () => clearTimeout(timer)
  }, [expanded])

  const rows = useMemo(() => {
    const result: Row[] = []
    const visit = (dir: string, depth: number) => {
      if (editing?.type === 'create' && editing.parent === dir) result.push({ depth, input: editing.dir ? 'dir' : 'file' })
      for (const entry of tree[dir] ?? []) {
        result.push({ depth, entry })
        if (entry.dir && expanded[entry.path]) visit(entry.path, depth + 1)
      }
    }
    if (root) visit(root, 0)
    return result
  }, [root, tree, expanded, editing])

  // Cada arquivo alterado colore também as pastas acima dele.
  const marks = useMemo(() => {
    const map = new Map<string, string>()
    for (const change of [...(git?.staged ?? []), ...(git?.changes ?? [])]) {
      map.set(change.path, change.status)
      for (let dir = dirname(change.path); root && dir.length > root.length; dir = dirname(dir))
        if (map.get(dir) !== 'M') map.set(dir, change.status === 'U' ? 'U' : 'M')
    }
    return map
  }, [git, root])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => setView((v) => ({ ...v, height: element.clientHeight })))
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])

  useEffect(() => {
    const index = rows.findIndex((r) => (editing?.type === 'create' ? r.input : r.entry?.path === selected))
    const element = scroller.current
    if (index === -1 || !element) return
    const top = index * ROW
    if (top < element.scrollTop) element.scrollTop = top
    else if (top + ROW > element.scrollTop + element.clientHeight) element.scrollTop = top + ROW - element.clientHeight
    // Só quando a seleção muda: recarregar a árvore não deve mexer na rolagem.
  }, [selected, editing])

  if (!root)
    return (
      <>
        <header className="side-head"><h2>Explorador</h2></header>
        <div className="empty">
          <p>Nenhuma pasta aberta.</p>
          <button className="primary" onClick={() => run('folder.open')}>Abrir pasta</button>
        </div>
      </>
    )

  const open = (entry: DirEntry, preview: boolean, focus = false) => {
    set({ selected: entry.path })
    if (!entry.dir) attempt(() => openFile(entry.path, { preview, focus }))
    else if (expanded[entry.path]) collapse(entry.path)
    else attempt(() => expand(entry.path))
  }

  const menuFor = (entry?: DirEntry) => {
    const dir = !entry ? root : entry.dir ? entry.path : dirname(entry.path)
    const copy = (text: string) => attempt(async () => {
      await navigator.clipboard.writeText(text)
      notify('Caminho copiado.')
    })
    return [
      { label: 'Novo arquivo', run: () => attempt(() => startCreate(false, dir)) },
      { label: 'Nova pasta', run: () => attempt(() => startCreate(true, dir)) },
      null,
      { label: 'Mostrar no Explorador do sistema', run: () => attempt(() => call('fs:reveal', entry?.path ?? root)) },
      { label: 'Copiar caminho', run: () => copy(entry?.path ?? root) },
      ...(entry
        ? [
            ...(entry.dir ? [] : [{ label: 'Abrir ao lado', run: () => attempt(() => openFile(entry.path, { aside: true })) }]),
            { label: 'Copiar caminho relativo', run: () => copy(relative(entry.path)) },
            null,
            { label: 'Renomear', key: 'F2', run: () => set({ editing: { type: 'rename', path: entry.path } }) },
            { label: 'Mover para a Lixeira', key: 'Delete', danger: true, run: () => attempt(() => trashItem(entry.path)) }
          ]
        : [])
    ]
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const index = rows.findIndex((r) => r.entry?.path === selected)
    const entry = rows[index]?.entry
    const select = (i: number) => {
      const next = rows[Math.min(rows.length - 1, Math.max(0, i))]?.entry
      if (next) set({ selected: next.path })
    }
    if (e.key === 'ArrowDown') select(index + 1)
    else if (e.key === 'ArrowUp') select(index - 1)
    else if (e.key === 'Home') select(0)
    else if (e.key === 'End') select(rows.length - 1)
    else if (!entry) return
    else if (e.key === 'Enter') open(entry, false, true)
    else if (e.key === ' ') open(entry, true)
    else if (e.key === 'ArrowRight') {
      if (entry.dir && !expanded[entry.path]) attempt(() => expand(entry.path))
      else if (entry.dir) select(index + 1)
    } else if (e.key === 'ArrowLeft') {
      if (entry.dir && expanded[entry.path]) collapse(entry.path)
      else if (dirname(entry.path) !== root) set({ selected: dirname(entry.path) })
    } else if (e.key === 'F2') set({ editing: { type: 'rename', path: entry.path } })
    else if (e.key === 'Delete') attempt(() => trashItem(entry.path))
    else return
    e.preventDefault()
  }

  const dropOn = (dir: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('application/x-pearl')) return
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(dir)
    },
    onDrop: (e: React.DragEvent) => {
      const from = e.dataTransfer.getData('application/x-pearl')
      e.stopPropagation()
      setDropTarget(null)
      if (from) attempt(() => moveInto(from, dir))
    }
  })

  const first = Math.max(0, Math.floor(view.top / ROW) - 8)
  const visible = rows.slice(first, Math.ceil((view.top + view.height) / ROW) + 8)

  return (
    <>
      <header className="side-head">
        <h2 title={root}>{basename(root)}</h2>
        <button title="Novo arquivo" aria-label="Novo arquivo" onClick={() => attempt(() => startCreate(false))}><FilePlus size={15} /></button>
        <button title="Nova pasta" aria-label="Nova pasta" onClick={() => attempt(() => startCreate(true))}><FolderPlus size={15} /></button>
        <button title="Recarregar" aria-label="Recarregar" onClick={() => attempt(refreshAll)}><RotateCw size={14} /></button>
        <button title="Recolher tudo" aria-label="Recolher tudo" onClick={collapseAll}><ChevronsDownUp size={15} /></button>
      </header>
      <div
        ref={scroller}
        className="tree"
        role="tree"
        aria-label="Arquivos"
        tabIndex={0}
        data-autofocus="explorer"
        data-moving={settled !== expanded || undefined}
        data-drop={dropTarget === root || undefined}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => openMenu(e, menuFor())}
        onDragLeave={() => setDropTarget(null)}
        {...dropOn(root)}
      >
        <div style={{ height: rows.length * ROW, position: 'relative' }}>
          {visible.map((row, i) => {
            const style = { top: (first + i) * ROW, paddingLeft: 6 + row.depth * 16, '--depth': row.depth }
            if (!row.entry)
              return (
                <div key="input" className="tree-row" style={style}>
                  <span className="twist" />
                  {row.input === 'dir' ? <Folder className="folder" size={16} /> : <FileIcon name="" />}
                  <NameInput />
                </div>
              )
            const { entry } = row
            const mark = marks.get(entry.path)
            return (
              <div
                key={entry.path}
                className="tree-row"
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={selected === entry.path}
                aria-expanded={entry.dir ? !!expanded[entry.path] : undefined}
                data-git={mark}
                data-drop={dropTarget === entry.path || undefined}
                style={style}
                title={entry.path}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-pearl', entry.path)}
                onClick={() => open(entry, true)}
                onDoubleClick={() => !entry.dir && open(entry, false, true)}
                onContextMenu={(e) => {
                  set({ selected: entry.path })
                  openMenu(e, menuFor(entry))
                }}
                {...dropOn(entry.dir ? entry.path : dirname(entry.path))}
              >
                {entry.dir ? <ChevronRight className="twist" size={14} /> : <span className="twist" />}
                {!entry.dir ? (
                  <FileIcon name={entry.name} />
                ) : expanded[entry.path] ? (
                  <FolderOpen className="folder" size={16} strokeWidth={1.7} />
                ) : (
                  <Folder className="folder" size={16} strokeWidth={1.7} />
                )}
                {editing?.type === 'rename' && editing.path === entry.path ? (
                  <NameInput initial={entry.name} />
                ) : (
                  <span className="label">{entry.name}</span>
                )}
                {mark && !entry.dir && <span className="mark">{mark}</span>}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
