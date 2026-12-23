import type { ThemeName } from '../../shared/themes'
import { create } from 'zustand'
import {
  defaultSettings,
  type DirEntry,
  type GitStatus,
  type LanguageServerId,
  type PearlApi,
  type Requests,
  type SearchOptions,
  type SearchResult,
  type Settings,
  type UnityProject
} from '../../shared/types'

import type { LogEntry } from './unity'

declare global {
  interface Window {
    pearl: PearlApi
  }
}

/** Chama o processo principal e limpa o prefixo técnico que o Electron põe nos erros. */
export async function call<K extends keyof Requests>(
  channel: K,
  ...args: Parameters<Requests[K]>
): Promise<ReturnType<Requests[K]>> {
  try {
    return await window.pearl.invoke(channel, ...args)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''))
  }
}

export interface Tab {
  id: string
  kind: 'text' | 'image' | 'binary' | 'diff' | 'screen' | 'review'
  path: string | null
  name: string
  dirty: boolean
  deleted?: boolean
  dataUrl?: string
  size?: number
  diff?: { rel: string; from?: string; staged: boolean }
  /** Arquivo .uxml desenhado nesta aba. */
  screen?: string
}

/** Uma divisão do editor. O mesmo arquivo pode aparecer em mais de uma. */
export interface Group {
  id: number
  /** Ids das abas, na ordem em que aparecem. */
  tabs: string[]
  activeId: string | null
  /** Aba temporária (em itálico), reaproveitada pelo próximo arquivo aberto. */
  preview: string | null
  /** Parte da largura; a soma das divisões é 1000. */
  size: number
}

export interface MenuItem {
  label: string
  key?: string
  danger?: boolean
  disabled?: boolean
  run: () => void
}

export interface PickItem {
  label: string
  detail?: string
  /** Amostra de um tema: fundo e cores. */
  swatch?: { bg: string; colors: string[] }
  /** Chamado quando o item fica em destaque. */
  preview?: () => void
  run: () => void
}

export type Palette =
  | { kind: 'quick'; text: string }
  | {
      kind: 'pick'
      placeholder: string
      items: PickItem[]
      /** Permite criar um valor novo com o texto digitado. */
      create?: { label: (text: string) => string; run: (text: string) => void }
      /** Item em destaque ao abrir. */
      selected?: number
      /** Chamado ao fechar, com ou sem escolha. */
      onClose?: () => void
    }

export interface Problem {
  path: string
  message: string
  severity: 'error' | 'warning'
  line: number
  col: number
}

export type SidebarView = 'explorer' | 'search' | 'git' | 'unity' | 'claude'

export interface State {
  platform: string
  version: string
  settingsPath: string
  settings: Settings
  recent: string[]
  root: string | null

  tree: Record<string, DirEntry[]>
  expanded: Record<string, true>
  selected: string | null
  editing: { type: 'create'; parent: string; dir: boolean } | { type: 'rename'; path: string } | null

  /** Tudo o que está aberto, em qualquer divisão. */
  tabs: Tab[]
  /** Há sempre pelo menos uma; só a única pode estar vazia. */
  groups: Group[]
  activeGroup: number
  cursor: { line: number; col: number; selected: number }
  docInfo: { language: string; encoding: string; eol: string; indent: string } | null
  problems: Problem[]
  languageServers: Partial<Record<LanguageServerId, 'starting' | 'ready' | 'failed'>>

  sidebar: SidebarView | null
  sidebarWidth: number
  /** O terminal em que o Claude Code roda, na barra lateral. Fica vivo ao trocar de área. */
  claudeTerminal: number | null
  panel: 'terminal' | 'problems' | 'unity' | null
  panelHeight: number
  terminals: { id: number; title: string }[]
  activeTerminal: number | null
  reading: boolean

  search: SearchOptions
  searchResult: SearchResult | null
  searchError: string | null
  searching: boolean

  git: GitStatus | null
  commitMessage: string
  gitBusy: string | null
  /** Tarefa demorada do processo principal, como um download. */
  busy: string | null
  /** Projeto de Roblox da pasta e a sincronização com o Studio. */
  rojo: { project: string | null; address: string | null; starting: boolean }
  /** Projeto Unity da pasta e o console dele. */
  unity: UnityProject | null
  unityLogs: LogEntry[]

  palette: Palette | null
  /** Tema mostrado enquanto a pessoa percorre a lista, antes de escolher. */
  themePreview: ThemeName | null
  menu: { x: number; y: number; items: (MenuItem | null)[] } | null
  toasts: { id: number; text: string; type: 'info' | 'error' }[]
}

export const useStore = create<State>(() => ({
  platform: 'win32',
  version: '',
  settingsPath: '',
  settings: defaultSettings,
  recent: [],
  root: null,

  tree: {},
  expanded: {},
  selected: null,
  editing: null,

  tabs: [],
  groups: [{ id: 1, tabs: [], activeId: null, preview: null, size: 1000 }],
  activeGroup: 1,
  cursor: { line: 1, col: 1, selected: 0 },
  docInfo: null,
  problems: [],
  languageServers: {},

  sidebar: 'explorer',
  sidebarWidth: 270,
  claudeTerminal: null,
  panel: null,
  panelHeight: 260,
  terminals: [],
  activeTerminal: null,
  reading: false,

  search: { query: '', regex: false, caseSensitive: false, wholeWord: false, include: '', exclude: '' },
  searchResult: null,
  searchError: null,
  searching: false,

  git: null,
  commitMessage: '',
  gitBusy: null,
  busy: null,
  rojo: { project: null, address: null, starting: false },
  unity: null,
  unityLogs: [],

  palette: null,
  themePreview: null,
  menu: null,
  toasts: []
}))

export const get = useStore.getState
export const set = useStore.setState

/** Aba visível na divisão em uso. */
export const activeIdOf = (s: State): string | null => s.groups.find((g) => g.id === s.activeGroup)?.activeId ?? null

let toastId = 0
export function notify(text: string, type: 'info' | 'error' = 'info'): void {
  const id = ++toastId
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, type }] }))
  setTimeout(() => dismissToast(id), type === 'error' ? 9000 : 4000)
}

export const dismissToast = (id: number): void => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))

/** Executa uma ação e mostra o erro ao usuário, se houver. */
export function attempt(action: () => unknown): void {
  void (async () => {
    try {
      await action()
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error')
    }
  })()
}

export const basename = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
export const dirname = (path: string): string => {
  const parent = path.replace(/[\\/][^\\/]*$/, '')
  return /^[A-Za-z]:$/.test(parent) ? parent + '\\' : parent || '/'
}
export const joinPath = (dir: string, name: string): string => {
  const sep = get().platform === 'win32' ? '\\' : '/'
  return dir.replace(/[\\/]$/, '') + sep + name.replace(/[\\/]/g, sep)
}
export const isInside = (path: string, dir: string): boolean =>
  path === dir || path.startsWith(dir.replace(/[\\/]$/, '') + (dir.includes('\\') ? '\\' : '/'))
export const relative = (path: string): string => {
  const { root } = get()
  return root && path !== root && isInside(path, root) ? path.slice(root.replace(/[\\/]$/, '').length + 1) : path
}
/** "c:\x" e "C:\x" são o mesmo arquivo; usa sempre a letra maiúscula. */
export const canonical = (path: string): string => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase())

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** Tema na tela: o da prévia ou o escolhido. */
export const shownTheme = (s: State): ThemeName => s.themePreview ?? s.settings['workbench.theme']

/** Respeita a opção do sistema operacional além da nossa. */
export const animated = (): boolean => get().settings['workbench.animations'] && !reducedMotion.matches
