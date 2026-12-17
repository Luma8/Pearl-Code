import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { call, get, set, shownTheme, useStore } from './store'
import { terminalTheme } from './themes'

interface View {
  term: Terminal
  fit: FitAddon
  element: HTMLDivElement
}

const views = new Map<number, View>()
/** Saída que chegou antes de o terminal ficar pronto na interface. */
const early = new Map<number, string>()

export async function createTerminal(): Promise<void> {
  const { settings } = get()
  const { id, title } = await call('term:create', 100, 24)
  const term = new Terminal({
    fontFamily: settings['editor.fontFamily'],
    fontSize: settings['terminal.fontSize'],
    lineHeight: 1.25,
    cursorBlink: true,
    scrollback: 10_000,
    theme: terminalTheme(shownTheme(get()))
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  const element = document.createElement('div')
  element.className = 'terminal-view'
  term.open(element)

  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown' || !event.ctrlKey || event.altKey) return true
    const key = event.key.toLowerCase()
    if (key === 'c' && term.hasSelection()) {
      void navigator.clipboard.writeText(term.getSelection())
      term.clearSelection()
      event.preventDefault()
      return false
    }
    // Deixa o navegador colar; sem isto o shell receberia o caractere de controle.
    return key !== 'v'
  })
  term.onData((data) => void call('term:write', id, data))
  term.onResize(({ cols, rows }) => void call('term:resize', id, cols, rows))

  views.set(id, { term, fit, element })
  term.write(early.get(id) ?? '')
  early.delete(id)
  set((s) => ({ terminals: [...s.terminals, { id, title }], activeTerminal: id, panel: 'terminal' }))
}

/** Mostra o painel de terminal, abrindo o primeiro se ainda não houver nenhum. */
export async function showTerminal(): Promise<void> {
  set({ panel: 'terminal', reading: false })
  if (!get().terminals.length) await createTerminal()
  else focusTerminal()
}

export const focusTerminal = (): void => views.get(get().activeTerminal ?? -1)?.term.focus()

export function attachTerminal(id: number, host: HTMLElement): () => void {
  const view = views.get(id)
  if (!view) return () => {}
  host.replaceChildren(view.element)
  const observer = new ResizeObserver(() => {
    if (host.clientWidth > 40 && host.clientHeight > 20) view.fit.fit()
  })
  observer.observe(host)
  view.term.focus()
  return () => observer.disconnect()
}

function forget(id: number): void {
  views.get(id)?.term.dispose()
  views.delete(id)
  set((s) => {
    const terminals = s.terminals.filter((t) => t.id !== id)
    return {
      terminals,
      activeTerminal: s.activeTerminal === id ? (terminals.at(-1)?.id ?? null) : s.activeTerminal,
      panel: s.panel === 'terminal' && !terminals.length ? null : s.panel
    }
  })
}

export function killTerminal(id: number): void {
  void call('term:kill', id)
  forget(id)
}

export function killTerminals(): void {
  for (const { id } of get().terminals) killTerminal(id)
}

export function connectTerminals(): void {
  window.pearl.on('term:data', ({ id, data }) => {
    const view = views.get(id)
    if (view) view.term.write(data)
    else early.set(id, (early.get(id) ?? '') + data)
  })
  window.pearl.on('term:exit', ({ id }) => forget(id))
  useStore.subscribe((s, previous) => {
    if (s.settings === previous.settings && s.themePreview === previous.themePreview) return
    for (const { term, fit, element } of views.values()) {
      term.options.theme = terminalTheme(shownTheme(s))
      term.options.fontSize = s.settings['terminal.fontSize']
      term.options.fontFamily = s.settings['editor.fontFamily']
      if (element.isConnected) fit.fit()
    }
  })
}
