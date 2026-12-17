import type { GitChange, SearchOptions, Settings } from '../../shared/types'
import { checkDisk, closeTabs, confirmDiscard, openFile, pathRenamed, refreshDiffs, restoreGroups, type SavedGroup } from './editor'
import { filesChanged, restartLanguageServers } from './lsp'
import { releaseReference } from './models'
import { monaco } from './monaco'
import { detectProject } from './roblox'
import { basename, call, canonical, dirname, get, isInside, joinPath, notify, set, useStore } from './store'
import { killTerminals } from './terminals'
import { detectUnity } from './unity'

// ---------------------------------------------------------------- pasta e sessão

const sessionKey = (root: string): string => `session:${root}`

export async function openFolder(input?: string): Promise<void> {
  const picked = input ?? (await call('dialog:folder'))
  if (!picked || picked === get().root) return
  if (!(await confirmDiscard(get().tabs))) return
  const root = canonical(await call('app:openFolder', picked))
  await leaveFolder()
  set({ root, recent: await call('app:recent'), sidebar: 'explorer' })
  await loadFolder()
}

export async function closeFolder(): Promise<void> {
  if (!get().root || !(await confirmDiscard(get().tabs))) return
  await call('app:closeFolder')
  await leaveFolder()
}

async function leaveFolder(): Promise<void> {
  // Zera a raiz antes de fechar as abas, para a sessão salva da pasta continuar intacta.
  set({ root: null, tree: {}, expanded: {}, selected: null, editing: null, git: null, searchResult: null, commitMessage: '', rojo: { project: null, address: null, starting: false }, unity: null, unityLogs: [] })
  if (get().panel === 'unity') set({ panel: null })
  set((s) => ({ tabs: s.tabs.map((t) => ({ ...t, dirty: false })) }))
  await closeTabs(get().tabs.map((t) => t.id))
  killTerminals()
  restartLanguageServers()
  fileList = null
}

/** Carrega a árvore e reabre o que estava aberto nesta pasta. */
export async function loadFolder(): Promise<void> {
  const { root, settings } = get()
  if (!root) return
  document.title = `${basename(root)} — Pearl Code`
  await Promise.all([loadDir(root), detectProject(), detectUnity()])
  const saved = settings['workbench.restoreSession'] ? localStorage.getItem(sessionKey(root)) : null
  void refreshGit()
  if (!saved) return
  const session = JSON.parse(saved) as { groups?: SavedGroup[]; activeGroup?: number; tabs?: string[]; active?: string | null; expanded: string[] }
  // Antes das divisões, a sessão guardava uma lista única de abas.
  const groups = session.groups ?? [{ tabs: session.tabs ?? [], active: session.active ?? null, size: 1000 }]
  // Pastas de cima primeiro; as apagadas desde a última vez são ignoradas.
  for (const dir of session.expanded.sort()) await expand(dir).catch(() => {})
  await restoreGroups(groups, session.activeGroup ?? 0)
}

let sessionTimer: ReturnType<typeof setTimeout>
function saveSession(): void {
  const { root, tabs, groups, activeGroup, expanded } = get()
  if (!root) return
  const files = new Set(tabs.filter((t) => t.path && !t.diff).map((t) => t.id))
  const kept = groups.map((g) => ({ ...g, tabs: g.tabs.filter((id) => files.has(id)) })).filter((g) => g.tabs.length)
  localStorage.setItem(
    sessionKey(root),
    JSON.stringify({
      groups: kept.map((g): SavedGroup => ({ tabs: g.tabs, active: g.activeId, size: g.size })),
      activeGroup: Math.max(0, kept.findIndex((g) => g.id === activeGroup)),
      expanded: Object.keys(expanded)
    })
  )
}

export function trackSession(): void {
  useStore.subscribe((s, previous) => {
    if (!s.root || s.root !== previous.root) return
    if (s.groups === previous.groups && s.activeGroup === previous.activeGroup && s.expanded === previous.expanded) return
    clearTimeout(sessionTimer)
    sessionTimer = setTimeout(saveSession, 400)
  })
}

// ---------------------------------------------------------------- árvore de arquivos

async function loadDir(dir: string): Promise<void> {
  const entries = await call('fs:readDir', dir)
  set((s) => ({ tree: { ...s.tree, [dir]: entries } }))
}

export async function expand(dir: string): Promise<void> {
  if (!get().tree[dir]) await loadDir(dir)
  set((s) => ({ expanded: { ...s.expanded, [dir]: true } }))
}

export function collapse(dir: string): void {
  set((s) => {
    const { [dir]: _, ...expanded } = s.expanded
    return { expanded }
  })
}

export const collapseAll = (): void => set({ expanded: {} })

/** Abre as pastas até o arquivo e o seleciona. */
export async function revealInTree(path: string): Promise<void> {
  const { root } = get()
  if (!root || !isInside(path, root)) return
  const parents: string[] = []
  for (let dir = dirname(path); isInside(dir, root) && dir !== root; dir = dirname(dir)) parents.unshift(dir)
  for (const dir of parents) await expand(dir)
  set({ sidebar: 'explorer', selected: path })
}

async function refreshTree(dirs: Iterable<string>): Promise<void> {
  for (const dir of dirs) {
    if (!get().tree[dir]) continue
    try {
      await loadDir(dir)
    } catch {
      // A pasta foi apagada: esquece ela e o que havia dentro.
      set((s) => ({
        tree: Object.fromEntries(Object.entries(s.tree).filter(([key]) => !isInside(key, dir))),
        expanded: Object.fromEntries(Object.entries(s.expanded).filter(([key]) => !isInside(key, dir)))
      }))
    }
  }
}

export async function refreshAll(): Promise<void> {
  fileList = null
  await refreshTree(Object.keys(get().tree))
  await checkDisk()
  await refreshGit()
}

/** Pasta onde um novo item deve nascer, segundo a seleção atual. */
function targetDir(): string | null {
  const { selected, root, tree } = get()
  if (!root || !selected || !isInside(selected, root)) return root
  const entry = tree[dirname(selected)]?.find((e) => e.path === selected)
  return entry?.dir ? selected : dirname(selected)
}

export async function startCreate(dir: boolean, parent = targetDir()): Promise<void> {
  if (!parent) return
  set({ sidebar: 'explorer' })
  if (parent !== get().root) await expand(parent)
  set({ editing: { type: 'create', parent, dir } })
}

export async function finishEdit(name: string): Promise<void> {
  const { editing } = get()
  set({ editing: null })
  const clean = name.trim()
  if (!editing || !clean) return
  if (get().platform === 'win32' && /[<>:"|?*]/.test(clean)) throw new Error('O nome não pode ter < > : " | ? *')

  if (editing.type === 'create') {
    const path = joinPath(editing.parent, clean)
    await call('fs:create', path, editing.dir)
    await refreshTree([editing.parent])
    if (editing.dir) set({ selected: path })
    else await openFile(path)
    await revealInTree(path)
  } else if (clean !== basename(editing.path)) {
    await moveItem(editing.path, joinPath(dirname(editing.path), clean))
  }
}

export async function moveItem(from: string, to: string): Promise<void> {
  await call('fs:rename', from, to)
  await pathRenamed(from, to)
  await refreshTree(new Set([dirname(from), dirname(to)]))
  set({ selected: to })
}

export async function moveInto(from: string, dir: string): Promise<void> {
  if (dirname(from) === dir || from === dir) return
  const choice = await call('dialog:confirm', `Mover "${basename(from)}" para "${basename(dir)}"?`, '', ['Mover', 'Cancelar'])
  if (choice === 0) await moveItem(from, joinPath(dir, basename(from)))
}

export async function trashItem(path: string): Promise<void> {
  const detail = 'Você pode restaurar pela Lixeira do sistema.'
  if ((await call('dialog:confirm', `Mover "${basename(path)}" para a Lixeira?`, detail, ['Mover para a Lixeira', 'Cancelar'])) !== 0)
    return
  const inside = get().tabs.filter((t) => t.path && isInside(t.path, path))
  if (!(await closeTabs(inside.map((t) => t.id)))) return
  await call('fs:trash', path)
  await refreshTree([dirname(path)])
}

// ---------------------------------------------------------------- mudanças no disco

let fileList: Promise<string[]> | null = null
/** Lista usada pela abertura rápida; refeita quando algo muda na pasta. */
export function workspaceFiles(): Promise<string[]> {
  fileList ??= call('fs:listFiles')
  return fileList
}

export function watchDisk(): void {
  window.pearl.on('fs:changed', (change) => {
    const { changes, overflow, git } = change
    changes.forEach((c) => releaseReference(monaco.Uri.file(canonical(c.path))))
    filesChanged(change)
    void (async () => {
      const known = changes.map((c) => canonical(c.path))
      if (known.length || overflow) {
        fileList = null
        if (overflow || known.some((path) => path.endsWith('.project.json'))) await detectProject()
        await refreshTree(overflow ? Object.keys(get().tree) : new Set(known.map(dirname)))
        await checkDisk(overflow ? undefined : known)
      }
      if (git || known.length || overflow) await refreshGit()
    })().catch(() => {})
  })
  window.pearl.on('app:focus', () => {
    void checkDisk().catch(() => {})
    void refreshGit()
  })
}

// ---------------------------------------------------------------- git

let gitRunning = false
let gitAgain = false
export async function refreshGit(): Promise<void> {
  // Várias mudanças seguidas viram no máximo uma consulta extra.
  if (gitRunning) {
    gitAgain = true
    return
  }
  gitRunning = true
  try {
    const { root } = get()
    const git = await call('git:status')
    if (root === get().root) set({ git })
    await refreshDiffs()
  } catch {
    set({ git: null })
  } finally {
    gitRunning = false
  }
  if (gitAgain) {
    gitAgain = false
    await refreshGit()
  }
}

async function gitAction(label: string, action: () => Promise<unknown>): Promise<void> {
  if (get().gitBusy) return
  set({ gitBusy: label })
  try {
    await action()
  } finally {
    set({ gitBusy: null })
    await refreshGit()
  }
}

/** Renomeações ocupam dois caminhos no índice. */
const relsOf = (changes: GitChange[]): string[] => changes.flatMap((c) => (c.from ? [c.rel, c.from] : [c.rel]))

export const gitInit = (): Promise<void> => gitAction('Criando repositório…', () => call('git:init'))
export const gitStage = (changes: GitChange[]): Promise<void> =>
  gitAction('Preparando…', () => call('git:stage', relsOf(changes)))
export const gitUnstage = (changes: GitChange[]): Promise<void> =>
  gitAction('Retirando…', () => call('git:unstage', relsOf(changes)))

export async function gitDiscard(changes: GitChange[]): Promise<void> {
  const tracked = changes.some((c) => c.status !== 'U')
  const message = changes.length === 1 ? `Descartar as alterações em "${basename(changes[0].path)}"?` : `Descartar as alterações em ${changes.length} arquivos?`
  const detail = tracked
    ? 'Os arquivos voltam à última versão do Git. Isso não pode ser desfeito.'
    : 'Arquivos novos vão para a Lixeira do sistema.'
  if ((await call('dialog:confirm', message, detail, ['Descartar', 'Cancelar'])) !== 0) return
  await gitAction('Descartando…', () => call('git:discard', changes))
  await checkDisk()
}

export async function gitCommit(): Promise<void> {
  const { git, commitMessage } = get()
  if (!git) return
  if (!commitMessage.trim()) throw new Error('Escreva uma mensagem para o commit.')
  if (!git.staged.length && !git.changes.length) throw new Error('Não há alterações para commitar.')
  await gitAction('Commitando…', async () => {
    if (!git.staged.length) await call('git:stage', relsOf(git.changes))
    await call('git:commit', commitMessage)
    set({ commitMessage: '' })
  })
}

export const gitPush = (): Promise<void> =>
  gitAction('Enviando…', async () => {
    await call('git:push')
    notify('Commits enviados.')
  })

export const gitPull = (): Promise<void> =>
  gitAction('Recebendo…', async () => {
    await call('git:pull')
    notify('Branch atualizada.')
  }).then(() => checkDisk())

const switchTo = (branch: string, create: boolean): Promise<void> =>
  gitAction('Trocando de branch…', () => call('git:checkout', branch, create)).then(() => checkDisk())

export async function pickBranch(attempt: (action: () => unknown) => void): Promise<void> {
  const current = get().git?.branch
  const branches = await call('git:branches')
  set({
    palette: {
      kind: 'pick',
      placeholder: 'Escolha uma branch ou digite o nome de uma nova',
      items: branches.map((branch) => ({
        label: branch,
        detail: branch === current ? 'atual' : undefined,
        run: () => attempt(() => (branch === current ? undefined : switchTo(branch, false)))
      })),
      create: {
        label: (text) => `Criar branch "${text}"`,
        run: (text) => attempt(() => switchTo(text.trim().replace(/\s+/g, '-'), true))
      }
    }
  })
}

// ---------------------------------------------------------------- busca

let searchTimer: ReturnType<typeof setTimeout>
let searchSeq = 0

export function updateSearch(patch: Partial<SearchOptions>): void {
  set((s) => ({ search: { ...s.search, ...patch } }))
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void runSearch(), 250)
}

export async function runSearch(): Promise<void> {
  clearTimeout(searchTimer)
  const { search, root } = get()
  const seq = ++searchSeq
  if (!search.query || !root) {
    void call('search:cancel')
    return set({ searchResult: null, searchError: null, searching: false })
  }
  set({ searching: true, searchError: null })
  try {
    const result = await call('search:run', search)
    if (seq === searchSeq && !result.cancelled) set({ searchResult: result })
  } catch (error) {
    if (seq === searchSeq) set({ searchResult: null, searchError: (error as Error).message })
  } finally {
    if (seq === searchSeq) set({ searching: false })
  }
}

// ---------------------------------------------------------------- configurações

export async function changeSettings(patch: Partial<Settings>): Promise<void> {
  await call('settings:set', patch)
  await checkDisk([get().settingsPath])
}
