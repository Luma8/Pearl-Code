import { flushSync } from 'react-dom'
import type { Encoding, FileContent, GitChange } from '../../shared/types'
import { pathOf, releaseReference } from './models'
import { languageName, languageOf, monaco } from './monaco'
import { attachMarks } from './review/marks'
import { activeIdOf, animated, basename, call, canonical, get, isInside, notify, set, useStore, type Group, type Tab } from './store'

interface Doc {
  model: monaco.editor.ITextModel
  /** Lado esquerdo, só em abas de comparação. */
  original?: monaco.editor.ITextModel
  savedVersion: number
  /** Rolagem e cursor em cada divisão. */
  views: Map<number, monaco.editor.ICodeEditorViewState | null>
  encoding: Encoding
  mtime: number | null
  /** Encadeia gravações do mesmo arquivo para não disputarem entre si. */
  saving: Promise<unknown>
  autoSave?: ReturnType<typeof setTimeout>
}

const ENCODING_NAMES: Record<Encoding, string> = {
  utf8: 'UTF-8',
  utf8bom: 'UTF-8 com BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
  windows1252: 'Windows-1252'
}

const docs = new Map<string, Doc>()

/** Os editores de uma divisão. */
interface Pane {
  code: monaco.editor.IStandaloneCodeEditor
  diff: monaco.editor.IStandaloneDiffEditor
  shown: string | null
}
const panes = new Map<number, Pane>()
const MAX_GROUPS = 3
let lastGroup = 1
let untitled = 0
/** Ids trocados por "Salvar como" enquanto uma aba está sendo fechada. */
const moved = new Map<string, string>()
/** Lugar de onde se pediu a definição "ao lado". O Monaco não avisa quando a busca termina sem resultado. */
let asideFrom: string | null = null

const activeGroup = (): Group => get().groups.find((g) => g.id === get().activeGroup)!
export const activeId = (): string | null => activeIdOf(get())
export const activeTab = (): Tab | undefined => get().tabs.find((t) => t.id === activeId())

/** Editor da divisão em uso. Se ela acabou de ser criada, termina de desenhá-la antes. */
export function getEditor(): monaco.editor.IStandaloneCodeEditor {
  if (!panes.has(get().activeGroup)) flushSync(() => {})
  return panes.get(get().activeGroup)!.code
}

/** Um elemento escondido não recebe foco: termina de desenhar a aba nova antes de focar. */
export function focusEditor(): void {
  flushSync(() => {})
  const { code, diff } = panes.get(get().activeGroup)!
  const kind = activeTab()?.kind
  if (kind === 'diff') diff.focus()
  else if (kind === 'text') code.focus()
  // Sem texto para focar, as teclas não podem continuar indo para a outra divisão.
  else if (document.activeElement?.closest('.code-host')) (document.activeElement as HTMLElement).blur()
}

const patchTab = (id: string, patch: Partial<Tab>): void =>
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))

// ---------------------------------------------------------------- montagem

function options(): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions {
  const { settings: s, reading } = get()
  const fontSize = s['editor.fontSize'] + (reading ? 2 : 0)
  return {
    fontSize,
    lineHeight: Math.round(fontSize * (s['editor.lineHeight'] + (reading ? 0.2 : 0))),
    fontFamily: s['editor.fontFamily'],
    fontLigatures: s['editor.fontLigatures'],
    wordWrap: reading || s['editor.wordWrap'] ? 'on' : 'off',
    minimap: { enabled: s['editor.minimap'] && !reading, renderCharacters: false },
    stickyScroll: { enabled: s['editor.stickyScroll'] },
    readOnly: reading,
    readOnlyMessage: { value: 'O modo leitura está ativo. Pressione F9 para editar.' }
  }
}

/** Cria os editores de uma divisão. Devolve a função que os desfaz. */
export function mountPane(group: number, container: HTMLElement, diffContainer: HTMLElement): () => void {
  const common = {
    automaticLayout: true,
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
    overviewRulerBorder: false,
    smoothScrolling: true,
    cursorSmoothCaretAnimation: 'on',
    cursorBlinking: 'smooth',
    padding: { top: 10, bottom: 10 },
    scrollBeyondLastLine: true,
    renderLineHighlight: 'all',
    fixedOverflowWidgets: true,
    ...options()
  } as const
  const code = monaco.editor.create(container, {
    ...common,
    model: null,
    bracketPairColorization: { enabled: true },
    guides: { bracketPairs: 'active', indentation: true },
    linkedEditing: true,
    mouseWheelZoom: false,
    tabSize: get().settings['editor.tabSize'],
    insertSpaces: get().settings['editor.insertSpaces'],
    detectIndentation: true
  })
  const diff = monaco.editor.createDiffEditor(diffContainer, {
    ...common,
    readOnly: true,
    originalEditable: false,
    renderSideBySide: true,
    hideUnchangedRegions: { enabled: true }
  })
  code.onDidChangeCursorSelection(updateCursor)
  code.onDidChangeModelLanguage(updateDocInfo)
  code.onDidChangeModelOptions(updateDocInfo)
  code.onDidFocusEditorWidget(() => focusGroup(group))
  lightTyping(code)
  attachMarks(code)

  panes.set(group, { code, diff, shown: null })
  const current = get().groups.find((g) => g.id === group)
  if (current) show(current)
  updateCursor()
  updateDocInfo()
  return () => {
    panes.delete(group)
    diff.setModel(null)
    diff.dispose()
    code.dispose()
  }
}

/** Acende por um instante o que acabou de ser digitado ou colado. */
function lightTyping(code: monaco.editor.IStandaloneCodeEditor): void {
  const light = code.createDecorationsCollection()
  let timer: ReturnType<typeof setTimeout> | undefined
  code.onDidChangeModelContent(({ changes, isFlush }) => {
    clearTimeout(timer)
    light.clear()
    if (isFlush || changes.length !== 1 || !changes[0].text.trim() || !code.hasTextFocus() || !animated()) return
    const { text, range } = changes[0]
    const lines = text.split(/\r\n|\r|\n/)
    const start = { lineNumber: range.startLineNumber, column: range.startColumn }
    const long = lines.length > 1
    light.set([
      long
        ? { range: new monaco.Range(start.lineNumber, 1, start.lineNumber + lines.length - 1, 1), options: { isWholeLine: true, className: 'landed' } }
        : { range: new monaco.Range(start.lineNumber, start.column, start.lineNumber, start.column + text.length), options: { inlineClassName: 'typed' } }
    ])
    timer = setTimeout(() => light.clear(), long ? 700 : 420)
  })
}

/** Faz as linhas entrarem em cascata quando o arquivo aparece. */
function cascade(code: monaco.editor.IStandaloneCodeEditor): void {
  const host = code.getContainerDomNode()
  if (!animated()) return
  host.dataset.entering = ''
  setTimeout(() => delete host.dataset.entering, 460)
}

/** Liga o estado aos editores. Chamado uma vez, antes da primeira divisão existir. */
export function connectEditors(): void {
  // "Ir para definição" e as referências chegam aqui, inclusive para arquivos fechados.
  monaco.editor.registerEditorOpener({
    async openCodeEditor(_source, resource, target) {
      if (resource.scheme !== 'file') return false
      const start = target && ('startLineNumber' in target ? { line: target.startLineNumber, col: target.startColumn } : { line: target.lineNumber, col: target.column })
      const aside = asideFrom !== null && asideFrom === JSON.stringify(currentPlace())
      asideFrom = null
      await openFile(pathOf(resource), { preview: true, at: start, aside })
      return true
    }
  })
  // O editor tem este atalho, mas sem saber das nossas divisões.
  monaco.editor.addCommand({ id: 'pearl.definitionAside', run: definitionAside })
  monaco.editor.addKeybindingRule({
    keybinding: monaco.KeyMod.chord(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, monaco.KeyCode.F12),
    command: 'pearl.definitionAside',
    when: 'editorTextFocus'
  })

  monaco.editor.onDidChangeMarkers(collectProblems)
  useStore.subscribe((s, previous) => {
    if (s.groups !== previous.groups) s.groups.forEach(show)
    if (s.groups !== previous.groups || s.activeGroup !== previous.activeGroup) {
      updateCursor()
      updateDocInfo()
    }
    if (s.settings !== previous.settings || s.reading !== previous.reading)
      for (const { code, diff } of panes.values()) {
        code.updateOptions(options())
        diff.updateOptions({ ...options(), readOnly: true })
      }
  })
}

/** Guarda a rolagem e o cursor do que está visível na divisão. */
function rememberView(group: number): void {
  const pane = panes.get(group)
  const doc = pane?.shown ? docs.get(pane.shown) : undefined
  if (doc && !doc.original) doc.views.set(group, pane!.code.saveViewState())
}

/** Copia a posição de leitura de uma divisão para outra. */
function copyView(id: string, from: number, to: number): void {
  rememberView(from)
  const views = docs.get(id)?.views
  if (views?.has(from)) views.set(to, views.get(from)!)
}

function show(group: Group): void {
  const pane = panes.get(group.id)
  if (!pane || pane.shown === group.activeId) return
  rememberView(group.id)
  const doc = group.activeId ? docs.get(group.activeId) : undefined
  pane.shown = group.activeId
  pane.code.setModel(doc && !doc.original ? doc.model : null)
  pane.diff.setModel(doc?.original ? { original: doc.original, modified: doc.model } : null)
  if (doc && !doc.original) {
    pane.code.restoreViewState(doc.views.get(group.id) ?? null)
    cascade(pane.code)
  }
}

function updateCursor(): void {
  const editor = panes.get(get().activeGroup)?.code
  if (!editor) return
  const model = editor.getModel()
  const selection = editor.getSelection()
  if (!model || !selection) return
  set({
    cursor: {
      line: selection.positionLineNumber,
      col: selection.positionColumn,
      selected: selection.isEmpty() ? 0 : model.getValueLengthInRange(selection)
    }
  })
}

function updateDocInfo(): void {
  const tab = activeTab()
  const doc = tab && docs.get(tab.id)
  if (!doc || doc.original) return set({ docInfo: null })
  const { insertSpaces, indentSize } = doc.model.getOptions()
  set({
    docInfo: {
      language: languageName(doc.model.getLanguageId()),
      encoding: ENCODING_NAMES[doc.encoding],
      eol: doc.model.getEOL() === '\n' ? 'LF' : 'CRLF',
      indent: insertSpaces ? `Espaços: ${indentSize}` : 'Tabulação'
    }
  })
}

function collectProblems(): void {
  const byUri = new Map(get().tabs.flatMap((t) => (t.path && docs.has(t.id) ? [[docs.get(t.id)!.model.uri.toString(), t.path]] : [])))
  const problems = monaco.editor
    .getModelMarkers({})
    .filter((m) => m.severity >= monaco.MarkerSeverity.Warning && byUri.has(m.resource.toString()))
    .map((m) => ({
      path: byUri.get(m.resource.toString())!,
      message: m.message,
      severity: m.severity === monaco.MarkerSeverity.Error ? ('error' as const) : ('warning' as const),
      line: m.startLineNumber,
      col: m.startColumn
    }))
  set({ problems: problems.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line) })
}

// ---------------------------------------------------------------- documentos

function addDoc(id: string, text: string, language: string, uri: monaco.Uri | undefined, encoding: Encoding, mtime: number | null): Doc {
  const { settings } = get()
  if (uri) releaseReference(uri)
  const model = monaco.editor.createModel(text, language, uri)
  model.updateOptions({ tabSize: settings['editor.tabSize'], insertSpaces: settings['editor.insertSpaces'] })
  model.detectIndentation(settings['editor.insertSpaces'], settings['editor.tabSize'])
  const doc: Doc = {
    model,
    savedVersion: model.getAlternativeVersionId(),
    views: new Map(),
    encoding,
    mtime,
    saving: Promise.resolve()
  }
  docs.set(id, doc)
  model.onDidChangeContent(() => refreshDirty(id, doc))
  return doc
}

function refreshDirty(id: string, doc: Doc): void {
  const tab = get().tabs.find((t) => t.id === id)
  if (!tab) return
  const dirty = doc.model.getAlternativeVersionId() !== doc.savedVersion
  if (dirty !== tab.dirty) patchTab(id, { dirty })
  if (dirty) pin(id)
  clearTimeout(doc.autoSave)
  if (dirty && tab.path && get().settings['files.autoSave'])
    doc.autoSave = setTimeout(() => void save(id, { auto: true }).catch((e: Error) => notify(e.message, 'error')), 1000)
}

function disposeDoc(id: string): void {
  const doc = docs.get(id)
  if (!doc) return
  clearTimeout(doc.autoSave)
  docs.delete(id)
  for (const pane of panes.values()) {
    if (pane.shown !== id) continue
    pane.shown = null
    pane.code.setModel(null)
    pane.diff.setModel(null)
  }
  doc.original?.dispose()
  doc.model.dispose()
}

// ---------------------------------------------------------------- divisões

/**
 * Único lugar que altera as divisões: descarta as que ficaram vazias, mantém uma ativa
 * e libera os arquivos que não aparecem mais em nenhuma.
 */
function setGroups(groups: Group[], active = get().activeGroup): void {
  const { groups: before, tabs } = get()
  let kept = groups.filter((g) => g.tabs.length)
  if (!kept.length) kept = [groups.find((g) => g.id === active) ?? groups[0]]
  if (!kept.some((g) => g.id === active)) active = kept[Math.max(0, Math.min(before.findIndex((g) => g.id === active) - 1, kept.length - 1))].id
  const total = kept.reduce((sum, g) => sum + g.size, 0)
  if (Math.abs(total - 1000) > 3) kept = kept.map((g) => ({ ...g, size: Math.round((g.size * 1000) / total) }))

  const open = new Set(kept.flatMap((g) => g.tabs))
  const closed = tabs.filter((t) => !open.has(t.id))
  set({ groups: kept, activeGroup: active, ...(closed.length ? { tabs: tabs.filter((t) => open.has(t.id)) } : {}) })
  closed.forEach((t) => disposeDoc(t.id))
}

/** Mostra a aba na divisão: ao lado da atual, ou no lugar da temporária. */
function place(group: Group, id: string, preview: boolean): Group {
  if (group.tabs.includes(id)) return { ...group, activeId: id, preview: !preview && group.preview === id ? null : group.preview }
  const tabs = [...group.tabs]
  if (preview && group.preview) tabs.splice(tabs.indexOf(group.preview), 1, id)
  else tabs.splice(tabs.indexOf(group.activeId ?? '') + 1 || tabs.length, 0, id)
  return { ...group, tabs, activeId: id, preview: preview ? id : group.preview }
}

function without(group: Group, ids: string[]): Group {
  const tabs = group.tabs.filter((id) => !ids.includes(id))
  let { activeId } = group
  if (activeId && ids.includes(activeId))
    activeId = group.tabs.slice(group.tabs.indexOf(activeId) + 1).find((id) => tabs.includes(id)) ?? tabs.at(-1) ?? null
  return { ...group, tabs, activeId, preview: group.preview && tabs.includes(group.preview) ? group.preview : null }
}

function selectActive(): void {
  const path = activeTab()?.path
  if (path) set({ selected: path })
}

/** Mostra uma aba já carregada na divisão em uso. */
function openHere(id: string, preview: boolean): void {
  setGroups(get().groups.map((g) => (g.id === get().activeGroup ? place(g, id, preview) : g)))
  selectActive()
}

export function activate(id: string, group = get().activeGroup): void {
  setGroups(get().groups.map((g) => (g.id === group && g.tabs.includes(id) ? { ...g, activeId: id } : g)), group)
  selectActive()
}

export function focusGroup(id: number): void {
  if (id === get().activeGroup || !get().groups.some((g) => g.id === id)) return
  set({ activeGroup: id })
  selectActive()
}

export function focusGroupAt(index: number): void {
  const group = get().groups[index]
  if (!group) return
  focusGroup(group.id)
  focusEditor()
}

/** Deixa de ser temporária. */
export function pin(id: string): void {
  if (get().groups.some((g) => g.preview === id))
    set((s) => ({ groups: s.groups.map((g) => (g.preview === id ? { ...g, preview: null } : g)) }))
}

export type Side = 'left' | 'right'

/** Cria uma divisão com a aba, ao lado de outra. A leitura continua do ponto em que estava em `from`. */
function addGroup(groups: Group[], id: string, beside: number, side: Side, from: number): void {
  const size = Math.round(1000 / (groups.length + 1))
  const fresh: Group = { id: ++lastGroup, tabs: [id], activeId: id, preview: null, size }
  const next = groups.map((g) => ({ ...g, size }))
  next.splice(next.findIndex((g) => g.id === beside) + (side === 'right' ? 1 : 0), 0, fresh)
  copyView(id, from, fresh.id)
  setGroups(next, fresh.id)
  selectActive()
}

const limitReached = (): void => notify(`O editor aceita até ${MAX_GROUPS} divisões.`)

/** Repete a aba em uma nova divisão à direita. */
export function split(id = activeId(), group = get().activeGroup): void {
  const { groups } = get()
  if (!id) return
  if (groups.length >= MAX_GROUPS) return limitReached()
  addGroup(groups, id, group, 'right', group)
  focusEditor()
}

/** Leva a aba para outra posição, outra divisão ou uma divisão nova ao lado de `to`. */
export function moveTab(id: string, from: number, to: number, { index, side }: { index?: number; side?: Side } = {}): void {
  const { groups } = get()
  const source = groups.find((g) => g.id === from)
  if (!source?.tabs.includes(id)) return
  const rest = groups.map((g) => (g.id === from ? without(g, [id]) : g))
  if (side) {
    const alone = source.tabs.length === 1
    if (alone && from === to) return
    if (groups.length - (alone ? 1 : 0) >= MAX_GROUPS) return limitReached()
    addGroup(rest, id, to, side, from)
  } else {
    if (from !== to) copyView(id, from, to)
    const old = source.tabs.indexOf(id)
    setGroups(
      rest.map((g) => {
        if (g.id !== to) return g
        if (g.tabs.includes(id)) return { ...g, activeId: id }
        const at = index === undefined ? g.tabs.length : from === to && index > old ? index - 1 : index
        const preview = from === to ? source.preview : g.preview
        return { ...g, tabs: g.tabs.toSpliced(at, 0, id), activeId: id, preview }
      }),
      to
    )
    selectActive()
  }
  focusEditor()
}

/** Move a aba atual para a divisão vizinha, criando-a se não existir. */
export function moveActiveTab(side: Side): void {
  const { groups } = get()
  const { id: from, activeId } = activeGroup()
  if (!activeId) return
  const target = groups[groups.findIndex((g) => g.id === from) + (side === 'right' ? 1 : -1)]
  if (target) moveTab(activeId, from, target.id)
  else moveTab(activeId, from, from, { side })
}

/** Muda a divisória entre duas divisões vizinhas. */
export function resizeGroup(index: number, size: number): void {
  const { groups } = get()
  const total = groups[index].size + groups[index + 1].size
  set({ groups: groups.map((g, i) => (i === index ? { ...g, size } : i === index + 1 ? { ...g, size: total - size } : g)) })
}

function reveal({ line, col, endCol }: { line: number; col: number; endCol?: number }): void {
  const editor = getEditor()
  editor.setSelection(new monaco.Range(line, col, line, endCol ?? col))
  editor.revealLineInCenterIfOutsideViewport(line)
}

interface OpenOptions {
  preview?: boolean
  focus?: boolean
  at?: { line: number; col: number; endCol?: number }
  /** Abre na outra divisão, criando uma se preciso. */
  aside?: boolean
  /** Abre em uma divisão nova deste lado. */
  side?: Side
  /** Abre na divisão em uso mesmo que ela esteja mostrando uma tela. */
  here?: boolean
}

const isOpen = (id: string): boolean => get().tabs.some((t) => t.id === id)

/** Prepara a aba de um arquivo já lido. Quem chama deve mostrá-la em seguida, sem esperar nada no meio. */
function adopt(path: string, file: FileContent): void {
  if (isOpen(path)) return
  const tab: Tab = { id: path, kind: file.kind, path, name: basename(path), dirty: false, size: file.size }
  if (file.kind === 'image') tab.dataUrl = file.dataUrl
  if (file.kind === 'text') addDoc(path, file.text, languageOf(path), monaco.Uri.file(path), file.encoding, file.mtime)
  set((s) => ({ tabs: [...s.tabs, tab] }))
}

/** Abre uma aba no fim da lista sem sair do arquivo atual. */
export async function openBackground(path: string): Promise<void> {
  if (isOpen(path)) return pin(path)
  const file = await call('fs:read', path)
  if (isOpen(path)) return
  adopt(path, file)
  setGroups(get().groups.map((g) => (g.id === get().activeGroup ? { ...g, tabs: [...g.tabs, path], activeId: g.activeId ?? path } : g)))
}

export interface SavedGroup {
  tabs: string[]
  active: string | null
  size: number
}

/** Reabre as divisões da última vez, ignorando arquivos que não existem mais. */
export async function restoreGroups(saved: SavedGroup[], active: number): Promise<void> {
  const paths = [...new Set(saved.flatMap((g) => g.tabs))]
  const files = await Promise.all(paths.map((path) => call('fs:read', path).catch(() => null)))
  if (!files.some(Boolean)) return
  paths.forEach((path, i) => files[i] && adopt(path, files[i]))

  const { groups } = get()
  const already = groups.flatMap((g) => g.tabs)
  const restored = saved.map((g, i): Group => {
    const tabs = [...new Set([...g.tabs.filter(isOpen), ...(i === 0 ? already : [])])]
    const shown = g.active && tabs.includes(g.active) ? g.active : (tabs.at(-1) ?? null)
    return { id: i === 0 ? groups[0].id : ++lastGroup, tabs, activeId: shown, preview: null, size: g.size }
  })
  setGroups(restored, (restored[active] ?? restored[0]).id)
  selectActive()
}

// ---------------------------------------------------------------- voltar e avançar

interface Place {
  group: number
  path: string
  line: number
  col: number
}
let past: Place[] = []
let future: Place[] = []

function currentPlace(): Place | null {
  const tab = activeTab()
  const position = getEditor().getPosition()
  return tab?.path && tab.kind === 'text' && position ? { group: get().activeGroup, path: tab.path, line: position.lineNumber, col: position.column } : null
}

/** Guarda onde a pessoa estava antes de um salto. */
function recordJump(): void {
  const place = currentPlace()
  if (!place) return
  const last = past.at(-1)
  if (last?.path !== place.path || last.line !== place.line) past = [...past.slice(-49), place]
  future = []
}

export async function navigate(direction: 'back' | 'forward'): Promise<void> {
  const from = direction === 'back' ? past : future
  const target = from.pop()
  if (!target) return
  const here = currentPlace()
  const { group, path, ...at } = target
  focusGroup(group)
  // Abre sem registrar um novo salto, que apagaria o caminho de volta.
  await openFile(path, { preview: !activeGroup().tabs.includes(path) || activeGroup().preview === path })
  reveal(at)
  if (here) (direction === 'back' ? future : past).push(here)
}

export async function openFile(input: string, { preview = false, focus = true, at, aside = false, side, here = false }: OpenOptions = {}): Promise<void> {
  const path = canonical(input)
  // O código não cobre a tela que está sendo vista, se houver outro lugar para ele.
  if (activeTab()?.screen && !aside && !side && !here) {
    const { groups, activeGroup } = get()
    const index = groups.findIndex((g) => g.id === activeGroup)
    const free = groups[index - 1] ?? groups[index + 1]
    if (free) focusGroup(free.id)
  }
  if (at || aside) recordJump()
  if (!isOpen(path)) adopt(path, await call('fs:read', path))

  const { groups } = get()
  const index = groups.findIndex((g) => g.id === get().activeGroup)
  const other = aside ? (groups[index + 1] ?? groups[index - 1]) : undefined
  // Com o editor vazio não há o que dividir.
  const wanted = activeGroup().tabs.length ? (side ?? (aside && !other ? 'right' : undefined)) : undefined
  if (other) focusGroup(other.id)
  if (wanted && groups.length < MAX_GROUPS) addGroup(groups, path, get().activeGroup, wanted, get().activeGroup)
  else {
    if (wanted) limitReached()
    openHere(path, preview)
  }
  if (at && docs.has(path)) reveal(at)
  if (focus) focusEditor()
}

let screens = 0
/** Mostra a tela de um .uxml ao lado do código, que continua em foco. */
export function openScreen(path: string): void {
  const { tabs, groups, activeGroup: from } = get()
  const known = tabs.find((t) => t.screen === path)
  const shown = known && groups.find((g) => g.tabs.includes(known.id))
  if (shown) return activate(known.id, shown.id)
  const id = `screen:${++screens}`
  set((s) => ({ tabs: [...s.tabs, { id, kind: 'screen', path: null, name: basename(path), dirty: false, screen: path }] }))
  const index = groups.findIndex((g) => g.id === from)
  const other = groups[index + 1] ?? (groups.length >= MAX_GROUPS ? groups[index - 1] : undefined)
  if (other) {
    focusGroup(other.id)
    openHere(id, false)
  } else if (groups[index].tabs.length) addGroup(groups, id, from, 'right', from)
  else openHere(id, false)
  if (get().groups.some((g) => g.id === from)) focusGroup(from)
  focusEditor()
}

/** Abre o código sem cobrir a divisão `group`, onde está a tela. */
export async function openBeside(path: string, at: { line: number; col: number }, group: number): Promise<void> {
  const others = get().groups.filter((g) => g.id !== group)
  const target = others.find((g) => g.tabs.includes(path)) ?? others.at(-1)
  if (target) focusGroup(target.id)
  await openFile(path, { at, side: target ? undefined : 'left', preview: !get().tabs.some((t) => t.id === path) })
}

/** Mostra a revisão das mudanças, uma só para a janela. */
export function openReview(): void {
  const id = 'review'
  const shown = get().groups.find((g) => g.tabs.includes(id))
  if (shown) return activate(id, shown.id)
  set((s) => ({ tabs: [...s.tabs, { id, kind: 'review', path: null, name: 'Mudanças', dirty: false }] }))
  openHere(id, false)
  focusEditor()
}

export const openModel = (id: string): monaco.editor.ITextModel | undefined => {
  const doc = docs.get(id)
  return doc && !doc.original ? doc.model : undefined
}

/** Texto de um arquivo aberto, com o que ainda não foi salvo. */
export const openText = (path: string): string | undefined => openModel(path)?.getValue()

/** Como "Ir para definição", mas sem perder de vista o lugar atual. */
export function definitionAside(): void {
  asideFrom = JSON.stringify(currentPlace())
  trigger('editor.action.revealDefinition')
}

export function newFile(): void {
  const name = `Sem título ${++untitled}`
  const id = `untitled:${untitled}`
  addDoc(id, '', 'plaintext', undefined, 'utf8', null)
  set((s) => ({ tabs: [...s.tabs, { id, kind: 'text', path: null, name, dirty: false }] }))
  openHere(id, false)
  focusEditor()
}

async function diffTexts(change: Pick<GitChange, 'path' | 'rel' | 'from'>, staged: boolean): Promise<[string, string]> {
  const original = await call('git:show', change.from ?? change.rel, staged)
  if (staged) return [original, await call('git:show', change.rel, false)]
  const file = (await call('fs:mtime', change.path)) === null ? null : await call('fs:read', change.path)
  return [original, file?.kind === 'text' ? file.text : file ? '(arquivo binário)' : '']
}

export async function openDiff(change: GitChange, staged: boolean): Promise<void> {
  const id = `diff:${staged ? 'staged' : 'changes'}:${change.rel}`
  if (!isOpen(id)) {
    const [original, modified] = await diffTexts(change, staged)
    if (!isOpen(id)) {
      const language = languageOf(change.path)
      const doc = addDoc(id, modified, language, undefined, 'utf8', null)
      doc.original = monaco.editor.createModel(original, language)
      const diff = { rel: change.rel, from: change.from, staged }
      set((s) => ({ tabs: [...s.tabs, { id, kind: 'diff', path: change.path, name: basename(change.path), dirty: false, diff }] }))
    }
  }
  openHere(id, true)
}

/** Atualiza as comparações abertas depois que o Git ou os arquivos mudam. */
export async function refreshDiffs(): Promise<void> {
  for (const tab of get().tabs.filter((t) => t.diff)) {
    const [original, modified] = await diffTexts({ ...tab.diff!, path: tab.path! }, tab.diff!.staged)
    const doc = docs.get(tab.id)
    if (!doc?.original) continue
    if (doc.original.getValue() !== original) doc.original.setValue(original)
    if (doc.model.getValue() !== modified) {
      doc.model.setValue(modified)
      doc.savedVersion = doc.model.getAlternativeVersionId()
      refreshDirty(tab.id, doc)
    }
  }
}

// ---------------------------------------------------------------- salvar e fechar

export async function save(id = activeId(), { auto = false } = {}): Promise<boolean> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = id ? docs.get(id) : undefined
  if (!tab || !doc || tab.kind !== 'text') return true
  if (!tab.path) return saveAs(tab.id)

  if (get().settings['editor.formatOnSave'] && !auto && id === activeId() && !get().reading)
    await getEditor().getAction('editor.action.formatDocument')?.run()

  const write = async (force: boolean): Promise<boolean> => {
    const version = doc.model.getAlternativeVersionId()
    const before = doc.encoding
    const result = await call('fs:write', tab.path!, doc.model.getValue(), before, force ? null : doc.mtime)
    if (result.status === 'conflict') {
      if (auto) {
        notify(`${tab.name} mudou no disco. Salve manualmente para escolher qual versão manter.`, 'error')
        return false
      }
      const choice = await call('dialog:confirm', `"${tab.name}" mudou no disco depois que você abriu.`, 'Qual versão você quer manter?', ['Manter a minha', 'Usar a do disco', 'Cancelar'])
      if (choice === 0) return write(true)
      if (choice === 1) await reload(tab.id, true)
      return choice === 1
    }
    doc.savedVersion = version
    doc.mtime = result.mtime
    if (result.encoding !== before) {
      doc.encoding = result.encoding
      updateDocInfo()
      notify(`${tab.name} agora está em UTF-8: há caracteres que não existem em Windows-1252.`)
    }
    patchTab(tab.id, { deleted: false })
    refreshDirty(tab.id, doc)
    return true
  }
  const task = doc.saving.then(() => write(false))
  doc.saving = task.catch(() => {})
  return task
}

export async function saveAs(id = activeId()): Promise<boolean> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = id ? docs.get(id) : undefined
  if (!tab || !doc || tab.kind !== 'text') return false
  const chosen = await call('dialog:save', tab.path ?? `${tab.name}.txt`)
  if (!chosen) return false
  const path = canonical(chosen)
  if (path === tab.id) return save(tab.id)
  await call('fs:write', path, doc.model.getValue(), doc.encoding, null)
  if (isOpen(path)) removeTabs([path])
  await retarget(tab.id, path, true)
  return true
}

export async function saveAll(): Promise<boolean> {
  for (const tab of get().tabs.filter((t) => t.dirty)) if (!(await save(tab.id))) return false
  return true
}

/** Aponta uma aba para outro caminho (salvar como, renomear), mantendo o texto e o cursor. */
async function retarget(id: string, path: string, saved: boolean): Promise<void> {
  const doc = docs.get(id)
  const tab = get().tabs.find((t) => t.id === id)
  if (!tab) return
  const dirty = tab.dirty && !saved
  moved.set(id, path)
  // Trocar o modelo tira o foco do editor; sem devolvê-lo, o que se digita em seguida se perde.
  let focused = false
  if (doc) {
    const mtime = await call('fs:mtime', path)
    get().groups.forEach((g) => rememberView(g.id))
    focused = !!document.activeElement?.closest('.code-host')
    const text = doc.model.getValue()
    disposeDoc(id)
    const next = addDoc(path, text, languageOf(path), monaco.Uri.file(path), doc.encoding, mtime)
    next.views = doc.views
    if (dirty) next.savedVersion = -1
  }
  const swap = <T,>(value: T): T | string => (value === id ? path : value)
  set((s) => ({
    tabs: s.tabs.map((t) => (t.id === id ? { ...t, id: path, path, name: basename(path), dirty, deleted: false } : t)),
    groups: s.groups.map((g) => ({ ...g, tabs: g.tabs.map(swap), activeId: swap(g.activeId), preview: g.preview === id ? null : g.preview }))
  }))
  if (focused) focusEditor()
}

export async function pathRenamed(from: string, to: string): Promise<void> {
  for (const tab of get().tabs)
    if (tab.path && !tab.diff && isInside(tab.path, from)) await retarget(tab.id, to + tab.path.slice(from.length), false)
    else if (tab.screen && isInside(tab.screen, from)) {
      const screen = to + tab.screen.slice(from.length)
      patchTab(tab.id, { screen, name: basename(screen) })
    }
}

async function reload(id: string, force = false): Promise<void> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = docs.get(id)
  if (!tab?.path || !doc || tab.diff) return
  const mtime = await call('fs:mtime', tab.path)
  if (mtime === null) {
    pin(id)
    return patchTab(id, { deleted: true })
  }
  if (tab.deleted) patchTab(id, { deleted: false })
  if (!force && (mtime === doc.mtime || get().tabs.find((t) => t.id === id)?.dirty)) return
  const file = await call('fs:read', tab.path)
  if (file.kind !== 'text' || !docs.has(id)) return
  doc.mtime = file.mtime
  doc.encoding = file.encoding
  if (doc.model.getValue() !== file.text) {
    const showing = [...panes.values()].filter((p) => p.shown === id).map(({ code }) => ({ code, state: code.saveViewState() }))
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: file.text }], () => null)
    doc.model.setEOL(file.text.includes('\r\n') ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF)
    for (const { code, state } of showing) code.restoreViewState(state)
  }
  doc.savedVersion = doc.model.getAlternativeVersionId()
  refreshDirty(id, doc)
}

/** Recarrega abas cujo arquivo mudou fora do editor. Sem lista, confere todas. */
export async function checkDisk(paths?: string[]): Promise<void> {
  const changed = paths && new Set(paths)
  for (const tab of get().tabs) if (tab.path && (!changed || changed.has(tab.path))) await reload(tab.id)
}

/** Tira as abas de uma divisão, ou de todas. */
function removeTabs(ids: string[], group?: number): void {
  setGroups(get().groups.map((g) => (group === undefined || g.id === group ? without(g, ids) : g)))
  collectProblems()
}

/** Pergunta sobre alterações não salvas. Devolve false se o usuário cancelar. */
export async function confirmDiscard(tabs: Tab[]): Promise<boolean> {
  const dirty = tabs.filter((t) => t.dirty)
  if (!dirty.length) return true
  const message = dirty.length === 1 ? `Salvar as alterações em "${dirty[0].name}"?` : `Salvar as alterações em ${dirty.length} arquivos?`
  const detail = dirty.length === 1 ? 'Se não salvar, elas serão perdidas.' : dirty.map((t) => t.name).join('\n')
  const choice = await call('dialog:confirm', message, detail, ['Salvar', 'Não salvar', 'Cancelar'])
  if (choice === 2) return false
  if (choice === 0) for (const tab of dirty) if (!(await save(tab.id))) return false
  return true
}

export async function closeTabs(ids: string[], group?: number): Promise<boolean> {
  // Um arquivo que continua visível em outra divisão não perde nada ao fechar aqui.
  const elsewhere = (id: string): boolean => group !== undefined && get().groups.some((g) => g.id !== group && g.tabs.includes(id))
  moved.clear()
  if (!(await confirmDiscard(get().tabs.filter((t) => ids.includes(t.id) && !elsewhere(t.id))))) return false
  removeTabs(ids.map((id) => moved.get(id) ?? id), group)
  if (activeId()) focusEditor()
  return true
}

export function cycleTab(step: number): void {
  const { tabs, activeId } = activeGroup()
  if (tabs.length) activate(tabs[(tabs.indexOf(activeId!) + step + tabs.length) % tabs.length])
}

// ---------------------------------------------------------------- comandos do editor

export function trigger(action: string): void {
  focusEditor()
  getEditor().trigger('pearl-code', action, null)
}

export function setLanguage(id: string): void {
  const model = getEditor().getModel()
  if (model) monaco.editor.setModelLanguage(model, id)
}

export function toggleEol(): void {
  const model = getEditor().getModel()
  if (!model || get().reading) return
  const { LF, CRLF } = monaco.editor.EndOfLineSequence
  model.pushEOL(model.getEOL() === '\n' ? CRLF : LF)
  updateDocInfo()
}

export function setIndent(insertSpaces: boolean, size: number): void {
  getEditor().getModel()?.updateOptions({ insertSpaces, tabSize: size, indentSize: size })
}
