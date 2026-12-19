import { useEffect, useRef } from 'react'
import { CircleAlert, Files, GitBranch, Search, SquareTerminal, X } from 'lucide-react'
import { commands, hint, run } from './commands'
import { ClaudeView } from './components/ClaudeView'
import { Explorer } from './components/Explorer'
import { ClaudeLogo, UnityLogo } from './components/logos'
import { GitView } from './components/GitView'
import { EditorArea } from './components/EditorArea'
import { Menu } from './components/Menu'
import { PaletteBox } from './components/Palette'
import { Panel } from './components/Panel'
import { Resizer } from './components/Resizer'
import { SearchView } from './components/SearchView'
import { StatusBar } from './components/StatusBar'
import { UnityView } from './components/UnityView'
import { projectHue, TitleBar } from './components/TitleBar'
import { Glider } from './components/motion'
import { applyTheme } from './monaco'
import { paintInterface } from './themes'
import { animated, dismissToast, get, set, shownTheme, useStore, type SidebarView } from './store'

interface Tool {
  command: string
  icon: typeof Files | typeof UnityLogo
  active: boolean
  toggle: () => void
  badge?: number
  alert?: boolean
}

function Tools({ tools }: { tools: Tool[] }) {
  return (
    <div className="tools">
      <Glider />
      {tools.map(({ command, icon: Icon, active, toggle, badge = 0, alert }) => (
        <button key={command} title={hint(command)} aria-label={commands.get(command)!.title} aria-pressed={active} onClick={toggle}>
          <Icon size={19} strokeWidth={1.7} />
          {badge > 0 && <span key={badge} className={alert ? 'badge alert' : 'badge'}>{badge > 99 ? '99+' : badge}</span>}
        </button>
      ))}
    </div>
  )
}

/** Em cima, o que abre na lateral; embaixo, o que abre no painel. */
function ToolStripe() {
  const { sidebar, panel, unity } = useStore()
  const pending = useStore((s) => (s.git ? s.git.staged.length + s.git.changes.length : 0))
  const errors = useStore((s) => s.problems.filter((p) => p.severity === 'error').length)
  const view = (id: SidebarView, icon: Tool['icon'], badge?: number): Tool => ({
    command: `view.${id}`,
    icon,
    badge,
    active: sidebar === id,
    toggle: () => (sidebar === id ? set({ sidebar: null }) : run(`view.${id}`))
  })
  return (
    <nav className="activity" aria-label="Áreas">
      <Tools
        tools={[
          view('explorer', Files),
          view('search', Search),
          view('git', GitBranch, pending),
          ...(unity ? [view('unity', UnityLogo)] : []),
          view('claude', ClaudeLogo)
        ]}
      />
      <span className="grow" />
      <Tools
        tools={[
          { command: 'view.problems', icon: CircleAlert, active: panel === 'problems', badge: errors, alert: true, toggle: () => run('view.problems') },
          { command: 'terminal.toggle', icon: SquareTerminal, active: panel === 'terminal', toggle: () => run('terminal.toggle') }
        ]}
      />
    </nav>
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  // Os avisos ficam sobre o editor, sem cobrir a barra lateral.
  const side = useStore((s) => (s.reading || s.settings['workbench.sidebarSide'] !== 'right' ? 0 : 44 + (s.sidebar ? s.sidebarWidth : 0)))
  return (
    <div className="toasts" role="status" style={{ '--side': `${side}px` }}>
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
  const theme = useStore(shownTheme)
  const { sidebar, sidebarWidth, panel, panelHeight, reading, menu, palette } = useStore()
  const motion = useStore((s) => s.settings['workbench.animations'])
  const right = useStore((s) => s.settings['workbench.sidebarSide'] === 'right')
  const root = useStore((s) => s.root)
  const applied = useRef(theme)

  useEffect(() => {
    if (applied.current === theme) return
    applied.current = theme
    const change = () => {
      paintInterface(theme)
      applyTheme(theme)
    }
    // A prévia acompanha a lista, sem esperar a transição.
    if (!animated() || get().palette) return change()
    // Se a transição for interrompida (janela escondida, por exemplo), o tema muda do mesmo jeito.
    document.startViewTransition(change).ready.catch(() => {})
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.motion = animated() ? 'on' : 'off'
  }, [motion])

  return (
    <div className="app" data-reading={reading || undefined} style={{ '--hue': projectHue(root) }}>
      <TitleBar />
      {/* Trocar de lado é só CSS: mudar a ordem aqui recriaria o editor. */}
      <div className="body" data-side={right ? 'right' : 'left'}>
        {!reading && <ToolStripe />}
        {!reading && sidebar && (
          <>
            <aside className="sidebar" style={{ width: sidebarWidth }}>
              <div key={sidebar} className="side-view">
                {sidebar === 'explorer' && <Explorer />}
                {sidebar === 'search' && <SearchView />}
                {sidebar === 'git' && <GitView />}
                {sidebar === 'unity' && <UnityView />}
                {sidebar === 'claude' && <ClaudeView />}
              </div>
            </aside>
            <Resizer axis="x" invert={right} value={sidebarWidth} min={180} max={640} onChange={(sidebarWidth) => set({ sidebarWidth })} />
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
