import { useCallback, useState } from 'react'
import { BookOpen, ChevronDown, GitBranch, Palette, Search, Settings as Gear } from 'lucide-react'
import { commands, hint, menuItem, run } from '../commands'
import { attempt, basename, set, useStore, type MenuItem } from '../store'
import { openFolder } from '../workspace'
import pearl from '../assets/pearl-small.png'
import { Menu } from './Menu'
import { Roll } from './motion'

const menus: [string, (string | null)[]][] = [
  ['Arquivo', ['file.new', 'window.new', null, 'file.open', 'folder.open', 'folder.recent', 'folder.close', null, 'file.save', 'file.saveAs', 'file.saveAll', 'settings.autoSave', null, 'settings.open', null, 'tab.close', 'window.close']],
  ['Editar', ['edit.undo', 'edit.redo', null, 'edit.cut', 'edit.copy', 'edit.paste', null, 'edit.find', 'edit.replace', 'view.search', null, 'edit.comment', 'edit.format', 'edit.rename', 'edit.quickFix']],
  ['Exibir', ['go.command', null, 'view.explorer', 'view.search', 'view.git', 'view.unity', 'view.claude', 'git.review', 'view.problems', 'terminal.toggle', null, 'view.split', 'view.reading', 'view.sidebar', 'view.sidebarSide', 'view.wordWrap', 'view.minimap', 'view.animations', null, 'view.themes', 'view.theme', null, 'view.zoomIn', 'view.zoomOut', 'view.zoomReset']],
  ['Navegar', ['go.back', 'go.forward', null, 'go.file', 'go.line', 'go.symbol', 'go.projectSymbol', null, 'go.definition', 'go.definitionAside', 'go.implementation', 'go.references', null, 'git.nextChange', 'git.previousChange', null, 'tab.next', 'tab.previous', 'tab.moveLeft', 'tab.moveRight', 'view.revealActive']],
  ['Terminal', ['terminal.new', 'terminal.toggle', 'terminal.kill']],
  ['Roblox', ['roblox.new', null, 'roblox.sync', 'roblox.plugin']],
  ['Unity', ['unity.script', 'unity.screen', 'unity.console', null, 'unity.connect', 'csharp.enable']]
]

/** Cada projeto tem sempre a mesma cor, tirada do nome da pasta. */
export function projectHue(root: string | null): number {
  if (!root) return 225
  let hash = 0
  for (const char of basename(root).toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash % 360
}

function monogram(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+|(?<=\p{Ll})(?=\p{Lu})/u).filter(Boolean)
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? words[0]?.[1] ?? '')).toUpperCase()
}

function ProjectPill({ root }: { root: string | null }) {
  const recent = useStore((s) => s.recent)
  if (!root)
    return (
      <button className="pill" onClick={() => run('folder.open')}>
        <span className="label">&nbsp;Abrir pasta</span>
      </button>
    )
  const others = recent.filter((path) => path !== root).slice(0, 8)
  return (
    <button
      className="pill"
      title={root}
      aria-haspopup="menu"
      onClick={(e) => {
        const { left, bottom } = e.currentTarget.getBoundingClientRect()
        const items: (MenuItem | null)[] = [
          menuItem('folder.open'),
          menuItem('folder.close'),
          ...(others.length ? [null, ...others.map((path) => ({ label: basename(path), run: () => attempt(() => openFolder(path)) }))] : [])
        ]
        set({ menu: { x: left, y: bottom + 5, items } })
      }}
    >
      <span className="monogram" aria-hidden="true">{monogram(basename(root))}</span>
      <span className="label">{basename(root)}</span>
      <ChevronDown size={13} />
    </button>
  )
}

export function TitleBar() {
  const { root, git, reading } = useStore()
  const [open, setOpen] = useState<{ index: number; x: number; y: number } | null>(null)
  const close = useCallback(() => setOpen(null), [])

  const show = (index: number, button: HTMLElement) => {
    const rect = button.getBoundingClientRect()
    setOpen({ index, x: rect.left, y: rect.bottom + 5 })
  }
  const items: (MenuItem | null)[] = open ? menus[open.index][1].map((id) => (id ? menuItem(id) : null)) : []

  return (
    <header className="titlebar">
      {/* O símbolo guarda os menus; enquanto estão abertos, ocupam o lugar do projeto. */}
      <div className="menubar">
        <button className="brand" title="Menu" aria-label="Menu" aria-haspopup="menu" aria-expanded={!!open} onClick={(e) => (open ? close() : show(0, e.currentTarget))}>
          <img src={pearl} width={24} height={24} alt="" draggable={false} />
        </button>
        {open && (
          <div className="menu-words" role="menubar">
            {menus.map(([label], index) => (
              <button
                key={label}
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open.index === index}
                style={{ '--i': index }}
                onClick={(e) => (open.index === index ? close() : show(index, e.currentTarget))}
                onPointerEnter={(e) => open.index !== index && show(index, e.currentTarget)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {!open && <ProjectPill key={root} root={root} />}
      {!open && git && (
        <button className="pill branch" title="Trocar ou criar branch" onClick={() => run('git.branch')}>
          <GitBranch size={14} />
          <span className="label"><Roll text={git.branch} /></span>
          {git.ahead > 0 && <span>↑{git.ahead}</span>}
          {git.behind > 0 && <span>↓{git.behind}</span>}
        </button>
      )}
      <span className="grow" />
      <button className="finder" title={hint('go.file')} aria-label="Buscar arquivos e comandos" onClick={() => run('go.file')}>
        <Search size={14} />
        <span>Buscar</span>
        <kbd>{commands.get('go.file')!.key}</kbd>
      </button>
      <button className="head-icon" title={hint('view.reading')} aria-label="Modo leitura" aria-pressed={reading} onClick={() => run('view.reading')}>
        <BookOpen size={17} strokeWidth={1.7} />
      </button>
      <button className="head-icon" title={hint('view.themes')} aria-label="Escolher tema" onClick={() => run('view.themes')}>
        <Palette size={17} strokeWidth={1.7} />
      </button>
      <button className="head-icon" title={hint('settings.open')} aria-label="Configurações" onClick={() => run('settings.open')}>
        <Gear size={17} strokeWidth={1.7} />
      </button>
      {open && <Menu key={open.index} x={open.x} y={open.y} items={items} onClose={close} />}
    </header>
  )
}
