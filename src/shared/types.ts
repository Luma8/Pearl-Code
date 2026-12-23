import type { ThemeName } from './themes'

export interface DirEntry {
  name: string
  path: string
  dir: boolean
}

export type Encoding = 'utf8' | 'utf8bom' | 'utf16le' | 'utf16be' | 'windows1252'

export type FileContent =
  | { kind: 'text'; text: string; encoding: Encoding; mtime: number; size: number }
  | { kind: 'image'; dataUrl: string; size: number }
  | { kind: 'binary'; size: number }

export type WriteResult = { status: 'ok'; mtime: number; encoding: Encoding } | { status: 'conflict' }

export interface SearchOptions {
  query: string
  regex: boolean
  caseSensitive: boolean
  wholeWord: boolean
  include: string
  exclude: string
}

export interface SearchMatch {
  line: number
  col: number
  endCol: number
  preview: string
  hlStart: number
  hlEnd: number
}

export interface SearchResult {
  files: { path: string; rel: string; matches: SearchMatch[] }[]
  total: number
  truncated: boolean
  cancelled: boolean
}

export interface GitChange {
  /** Caminho absoluto no disco. */
  path: string
  /** Caminho relativo à raiz do repositório, com "/". */
  rel: string
  /** Nome anterior, quando o arquivo foi renomeado. */
  from?: string
  /** M, A, D, R, U (não rastreado) ou C (conflito). */
  status: string
}

export interface GitStatus {
  repo: string
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  hasCommits: boolean
  staged: GitChange[]
  changes: GitChange[]
}

export interface Settings {
  'workbench.theme': ThemeName
  'workbench.restoreSession': boolean
  'workbench.animations': boolean
  'workbench.sidebarSide': 'left' | 'right'
  'editor.fontSize': number
  'editor.fontFamily': string
  'editor.fontLigatures': boolean
  'editor.lineHeight': number
  'editor.tabSize': number
  'editor.insertSpaces': boolean
  'editor.wordWrap': boolean
  'editor.minimap': boolean
  'editor.stickyScroll': boolean
  'editor.formatOnSave': boolean
  'files.autoSave': boolean
  'terminal.shell': string
  'terminal.fontSize': number
}

export const defaultSettings: Settings = {
  'workbench.theme': 'pearl-dark',
  'workbench.restoreSession': true,
  'workbench.animations': true,
  'workbench.sidebarSide': 'left',
  'editor.fontSize': 14,
  'editor.fontFamily': "'JetBrains Mono', Consolas, monospace",
  'editor.fontLigatures': false,
  'editor.lineHeight': 1.6,
  'editor.tabSize': 2,
  'editor.insertSpaces': true,
  'editor.wordWrap': false,
  'editor.minimap': true,
  'editor.stickyScroll': true,
  'editor.formatOnSave': false,
  'files.autoSave': false,
  'terminal.shell': '',
  'terminal.fontSize': 13
}

export interface FsChange {
  changes: { path: string; type: 'created' | 'changed' | 'deleted' }[]
  /** Mudanças demais para listar: recarregue tudo. */
  overflow: boolean
  git: boolean
}

/** Arquivo pedido pela linha de comando, com o lugar onde parar: `arquivo.cs:12:5`. */
export interface FileTarget {
  path: string
  at?: { line: number; col: number }
}

export interface UnityProject {
  version: string
  /** Situação do nosso pacote dentro do projeto. */
  link: 'none' | 'outdated' | 'ready'
}

/** Um PanelSettings do projeto. */
export interface UnityPanel {
  path: string
  /** 0: tamanho fixo em pixels; 1: tamanho físico; 2: acompanha a tela. */
  mode: number
  scale: number
  reference: [number, number]
  /** 0: mistura largura e altura; 1: encolhe; 2: expande. */
  fit: number
  match: number
  /** Folha de estilo do tema (.tss), se for do projeto. */
  theme: string | null
}

/** Uma mensagem do console do Unity, ou um aviso para apagar as anteriores. */
export interface UnityLog {
  type: 'log' | 'warning' | 'error' | 'clear-all' | 'clear-log' | 'clear-compile'
  message: string
  stack: string
  compile: boolean
  at: { path: string; line: number; col: number } | null
}

export type LanguageServerId = 'typescript' | 'python' | 'luau' | 'csharp'

/** Mensagem JSON-RPC, sem o campo "jsonrpc". */
export interface LspMessage {
  id?: number | string | null
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string }
}

export interface InitialState {
  folder: string | null
  files: FileTarget[]
  recent: string[]
  settings: Settings
  settingsPath: string
  platform: string
  version: string
}

/** Chamadas renderer → main. O preload e o main implementam exatamente este contrato. */
export interface Requests {
  'app:init': () => InitialState
  'app:openFolder': (path: string) => string
  'app:closeFolder': () => void
  'app:newWindow': () => void
  'app:recent': () => string[]
  'app:closeWindow': () => void
  'app:confirmClose': () => void
  'app:devtools': () => void
  'dialog:folder': () => string | null
  'dialog:file': () => string | null
  'dialog:save': (defaultPath: string) => string | null
  'dialog:confirm': (message: string, detail: string, buttons: string[]) => number
  'fs:readDir': (path: string) => DirEntry[]
  'fs:read': (path: string) => FileContent
  'fs:write': (path: string, text: string, encoding: Encoding, expectedMtime: number | null) => WriteResult
  'fs:mtime': (path: string) => number | null
  'fs:create': (path: string, dir: boolean) => void
  'fs:rename': (from: string, to: string) => void
  'fs:trash': (path: string) => void
  'fs:reveal': (path: string) => void
  'fs:listFiles': () => string[]
  'search:run': (options: SearchOptions) => SearchResult
  'search:cancel': () => void
  'git:status': () => GitStatus | null
  'git:init': () => void
  'git:stage': (rels: string[]) => void
  'git:unstage': (rels: string[]) => void
  'git:discard': (changes: GitChange[]) => void
  'git:commit': (message: string) => void
  'git:show': (rel: string, staged: boolean) => string
  /** Texto do arquivo no índice, ou null se não há com o que comparar. */
  'git:base': (rel: string) => string | null
  /** Põe um texto no índice, desde que ele ainda tenha o conteúdo esperado. */
  'git:stageText': (rel: string, text: string, expected: string) => void
  'git:branches': () => string[]
  'git:checkout': (branch: string, create: boolean) => void
  'git:push': () => void
  'git:pull': () => void
  'settings:set': (patch: Partial<Settings>) => Settings
  'settings:ensure': () => string
  /** Pinta a barra de título do sistema durante a prévia de um tema. */
  'theme:preview': (name: ThemeName) => void
  /** Com program 'claude', o terminal executa o Claude Code na pasta aberta. */
  'term:create': (cols: number, rows: number, program?: 'claude') => { id: number; title: string }
  /** Onde está o comando claude, ou null se o Claude Code não estiver instalado. */
  'claude:find': () => string | null
  'term:write': (id: number, data: string) => void
  'term:resize': (id: number, cols: number, rows: number) => void
  'term:kill': (id: number) => void
  /** Devolve null se a pessoa preferiu não ativar a linguagem. */
  'lsp:start': (server: LanguageServerId) => number | null
  'lsp:send': (id: number, message: LspMessage) => void
  'lsp:stop': (id: number) => void
  'csharp:askAgain': () => void
  'roblox:project': () => string | null
  'roblox:sourcemap': () => string | null
  'roblox:create': (dir: string) => void
  'roblox:installPlugin': () => void
  'roblox:format': (path: string, text: string, tabSize: number, spaces: boolean) => string
  /** Liga a sincronização com o Studio e devolve o endereço. */
  'rojo:start': () => string
  'rojo:stop': () => void
  /** Descreve o projeto Unity da pasta e passa a acompanhar o console dele. */
  'unity:project': () => UnityProject | null
  'unity:connect': () => void
  'unity:panels': () => UnityPanel[]
  'unity:font': (path: string) => Uint8Array | null
  /** Abre o projeto no editor do Unity da versão dele, instalado pelo Unity Hub. */
  'unity:openEditor': () => void
}

/** Avisos main → renderer. */
export interface Events {
  'fs:changed': FsChange
  'settings:changed': Settings
  'settings:invalid': string
  'term:data': { id: number; data: string }
  'term:exit': { id: number; code: number }
  'lsp:message': { id: number; message: LspMessage }
  'lsp:exit': number
  /** O que está sendo feito em segundo plano, para a barra de status. */
  'app:busy': string | null
  /** A sincronização parou sem ninguém pedir. */
  'rojo:stopped': string
  'app:closeRequest': null
  'app:openFiles': FileTarget[]
  'unity:logs': UnityLog[]
  'app:focus': null
}

export interface PearlApi {
  invoke<K extends keyof Requests>(
    channel: K,
    ...args: Parameters<Requests[K]>
  ): Promise<ReturnType<Requests[K]>>
  on<K extends keyof Events>(channel: K, listener: (payload: Events[K]) => void): () => void
}
