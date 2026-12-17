import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { set, type MenuItem } from '../store'

/** Menu suspenso, usado pela barra de menus e pelos menus de contexto. */
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | null)[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    // offset*, e não getBoundingClientRect: a animação de abertura começa com o menu reduzido.
    const { offsetWidth: width, offsetHeight: height } = ref.current!
    setPosition({
      left: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - height - 4))
    })
    ref.current!.focus()
  }, [x, y])

  useEffect(() => {
    const close = (event: Event) => {
      const target = event.target as HTMLElement
      if (!ref.current?.contains(target) && !target.closest?.('.menubar')) onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  const move = (step: number) => {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[index === -1 ? (step > 0 ? 0 : buttons.length - 1) : (index + step + buttons.length) % buttons.length]?.focus()
  }

  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      tabIndex={-1}
      style={position}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowDown') move(1)
        else if (e.key === 'ArrowUp') move(-1)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {items.map((item, index) =>
        item ? (
          <button
            key={index}
            role="menuitem"
            disabled={item.disabled}
            className={item.danger ? 'danger' : undefined}
            onPointerEnter={(e) => e.currentTarget.focus()}
            onClick={() => {
              onClose()
              item.run()
            }}
          >
            <span>{item.label}</span>
            {item.key && <kbd>{item.key}</kbd>}
          </button>
        ) : (
          <hr key={index} />
        )
      )}
    </div>,
    document.body
  )
}

export function openMenu(event: React.MouseEvent, items: (MenuItem | null)[]): void {
  event.preventDefault()
  event.stopPropagation()
  set({ menu: { x: event.clientX, y: event.clientY, items } })
}
