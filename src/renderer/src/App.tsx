import { useEffect, useRef } from 'react'
import { BookOpen, Files, GitBranch, Search, Settings as Gear, X } from 'lucide-react'
import { commands, hint, run } from './commands'
import { Explorer } from './components/Explorer'
import { GitView } from './components/GitView'
import { EditorArea } from './components/EditorArea'
import { Menu } from './components/Menu'
import { PaletteBox } from './components/Palette'
import { Panel } from './components/Panel'
import { SearchView } from './components/SearchView'
import { StatusBar } from './components/StatusBar'
import { TitleBar } from './components/TitleBar'
import { applyTheme } from './monaco'
import { dismissToast, set, useStore, type SidebarView } from './store'

const views: { id: SidebarView; command: string; icon: typeof Files }[] = [
  { id: 'explorer', command: 'view.explorer', icon: Files },
  { id: 'search', command: 'view.search', icon: Search },
  { id: 'git', command: 'view.git', icon: GitBranch }
]

function ActivityBar() {
  const sidebar = useStore((s) => s.sidebar)
  const pending = useStore((s) => (s.git ? s.git.staged.length + s.git.changes.length : 0))
  return (
    <nav className="activity" aria-label="Áreas">
      {views.map(({ id, command, icon: Icon }) => (
        <button
          key={id}
          title={hint(command)}
          aria-label={commands.get(command)!.title}
          aria-pressed={sidebar === id}
          onClick={() => (sidebar === id ? set({ sidebar: null }) : run(command))}
        >
          <Icon size={20} strokeWidth={1.6} />
          {id === 'git' && pending > 0 && <span className="badge">{pending > 99 ? '99+' : pending}</span>}
        </button>
      ))}
      <span className="grow" />
      <button title={hint('view.reading')} aria-label="Modo leitura" onClick={() => run('view.reading')}>
        <BookOpen size={20} strokeWidth={1.6} />
      </button>
      <button title={hint('settings.open')} aria-label="Configurações" onClick={() => run('settings.open')}>
        <Gear size={20} strokeWidth={1.6} />
      </button>
    </nav>
  )
}

/** Divisória arrastável; também responde às setas do teclado. */
export function Resizer({ axis, value, min, max, onChange, invert }: {
  axis: 'x' | 'y'
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  invert?: boolean
}) {
  const start = useRef({ at: 0, value: 0 })
  const apply = (next: number) => onChange(Math.round(Math.min(max, Math.max(min, next))))
  const sign = invert ? -1 : 1
  return (
    <div
      className={`resizer ${axis}`}
      role="separator"
      tabIndex={0}
      aria-label="Redimensionar"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      onPointerDown={(e) => {
        start.current = { at: axis === 'x' ? e.clientX : e.clientY, value }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        apply(start.current.value + sign * ((axis === 'x' ? e.clientX : e.clientY) - start.current.at))
      }}
      onKeyDown={(e) => {
        if (e.key === (axis === 'x' ? 'ArrowRight' : 'ArrowDown')) apply(value + sign * 20)
        if (e.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowUp')) apply(value - sign * 20)
      }}
    />
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts" role="status">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.type}`}>
          <span>{toast.text}</span>
          <button aria-label="Dispensar aviso" onClick={() => dismissToast(toast.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export function App() {
  const theme = useStore((s) => s.settings['workbench.theme'])
  const { sidebar, sidebarWidth, panel, panelHeight, reading, menu, palette } = useStore()
  const applied = useRef(theme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (applied.current !== theme) applyTheme(theme)
    applied.current = theme
  }, [theme])

  return (
    <div className="app" data-reading={reading || undefined}>
      <TitleBar />
      <div className="body">
        {!reading && <ActivityBar />}
        {!reading && sidebar && (
          <>
            <aside className="sidebar" style={{ width: sidebarWidth }}>
              {sidebar === 'explorer' && <Explorer />}
              {sidebar === 'search' && <SearchView />}
              {sidebar === 'git' && <GitView />}
            </aside>
            <Resizer axis="x" value={sidebarWidth} min={180} max={640} onChange={(sidebarWidth) => set({ sidebarWidth })} />
          </>
        )}
        <main className="main">
          <EditorArea />
          {!reading && panel && (
            <>
              <Resizer axis="y" invert value={panelHeight} min={100} max={window.innerHeight - 220} onChange={(panelHeight) => set({ panelHeight })} />
              <Panel />
            </>
          )}
        </main>
      </div>
      <StatusBar />
      {palette && <PaletteBox key={palette.kind === 'quick' ? palette.text : palette.placeholder} palette={palette} />}
      {menu && <Menu {...menu} onClose={() => set({ menu: null })} />}
      <Toasts />
    </div>
  )
}
