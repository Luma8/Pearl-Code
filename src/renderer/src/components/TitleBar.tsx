import { useCallback, useState } from 'react'
import { Search } from 'lucide-react'
import { hint, menuItem, run } from '../commands'
import { basename, useStore, type MenuItem } from '../store'
import { Menu } from './Menu'

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M22.5 7.6A11 11 0 1 0 22.5 24.4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <rect x="22" y="11" width="4.5" height="10" rx="1.2" fill="var(--luma)" />
    </svg>
  )
}

const menus: [string, (string | null)[]][] = [
  ['Arquivo', ['file.new', 'window.new', null, 'file.open', 'folder.open', 'folder.recent', 'folder.close', null, 'file.save', 'file.saveAs', 'file.saveAll', 'settings.autoSave', null, 'settings.open', null, 'tab.close', 'window.close']],
  ['Editar', ['edit.undo', 'edit.redo', null, 'edit.cut', 'edit.copy', 'edit.paste', null, 'edit.find', 'edit.replace', 'view.search', null, 'edit.comment', 'edit.format', 'edit.rename', 'edit.quickFix']],
  ['Exibir', ['go.command', null, 'view.explorer', 'view.search', 'view.git', 'view.problems', 'terminal.toggle', null, 'view.split', 'view.reading', 'view.sidebar', 'view.wordWrap', 'view.minimap', 'view.theme', null, 'view.zoomIn', 'view.zoomOut', 'view.zoomReset']],
  ['Navegar', ['go.back', 'go.forward', null, 'go.file', 'go.line', 'go.symbol', 'go.projectSymbol', null, 'go.definition', 'go.definitionAside', 'go.implementation', 'go.references', null, 'tab.next', 'tab.previous', 'tab.moveLeft', 'tab.moveRight', 'view.revealActive']],
  ['Terminal', ['terminal.new', 'terminal.toggle', 'terminal.kill']]
]

export function TitleBar() {
  const root = useStore((s) => s.root)
  const [open, setOpen] = useState<{ index: number; x: number; y: number } | null>(null)
  const close = useCallback(() => setOpen(null), [])

  const show = (index: number, button: HTMLElement) => {
    const rect = button.getBoundingClientRect()
    setOpen({ index, x: rect.left, y: rect.bottom + 2 })
  }
  const items: (MenuItem | null)[] = open ? menus[open.index][1].map((id) => (id ? menuItem(id) : null)) : []

  return (
    <header className="titlebar">
      <span className="brand">
        <Logo />
      </span>
      <div className="menubar" role="menubar">
        {menus.map(([label], index) => (
          <button
            key={label}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open?.index === index}
            onClick={(e) => (open?.index === index ? close() : show(index, e.currentTarget))}
            onPointerEnter={(e) => open && open.index !== index && show(index, e.currentTarget)}
          >
            {label}
          </button>
        ))}
      </div>
      <button className="finder" title={hint('go.file')} onClick={() => run('go.file')}>
        <Search size={13} />
        <span>{root ? `Ir para arquivo em ${basename(root)}` : 'CodeLuma'}</span>
      </button>
      {open && <Menu key={open.index} x={open.x} y={open.y} items={items} onClose={close} />}
    </header>
  )
}
