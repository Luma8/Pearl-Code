import { flushSync } from 'react-dom'
import type { Encoding, GitChange } from '../../shared/types'
import { pathOf, releaseReference } from './models'
import { languageName, languageOf, monaco } from './monaco'
import { basename, call, canonical, get, isInside, notify, set, useStore, type Tab } from './store'

interface Doc {
  model: monaco.editor.ITextModel
  /** Lado esquerdo, só em abas de comparação. */
  original?: monaco.editor.ITextModel
  savedVersion: number
  viewState: monaco.editor.ICodeEditorViewState | null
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
let editor: monaco.editor.IStandaloneCodeEditor
let diffEditor: monaco.editor.IStandaloneDiffEditor
let shownId: string | null = null
let untitled = 0
/** Ids trocados por "Salvar como" enquanto uma aba está sendo fechada. */
const moved = new Map<string, string>()

export const getEditor = (): monaco.editor.IStandaloneCodeEditor => editor
/** Um elemento escondido não recebe foco: termina de desenhar a aba nova antes de focar. */
export function focusEditor(): void {
  flushSync(() => {})
  editor.focus()
}
export const activeTab = (): Tab | undefined => get().tabs.find((t) => t.id === get().activeId)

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

export function mountEditors(container: HTMLElement, diffContainer: HTMLElement): void {
  const common = {
    automaticLayout: true,
    smoothScrolling: true,
    cursorSmoothCaretAnimation: 'on',
    cursorBlinking: 'smooth',
    padding: { top: 10, bottom: 10 },
    scrollBeyondLastLine: true,
    renderLineHighlight: 'all',
    fixedOverflowWidgets: true,
    ...options()
  } as const
  editor = monaco.editor.create(container, {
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
  diffEditor = monaco.editor.createDiffEditor(diffContainer, {
    ...common,
    readOnly: true,
    originalEditable: false,
    renderSideBySide: true,
    hideUnchangedRegions: { enabled: true }
  })

  editor.onDidChangeCursorSelection(updateCursor)
  editor.onDidChangeModelLanguage(updateDocInfo)
  editor.onDidChangeModelOptions(updateDocInfo)

  // "Ir para definição" e as referências chegam aqui, inclusive para arquivos fechados.
  monaco.editor.registerEditorOpener({
    async openCodeEditor(_source, resource, target) {
      if (resource.scheme !== 'file') return false
      const start = target && ('startLineNumber' in target ? { line: target.startLineNumber, col: target.startColumn } : { line: target.lineNumber, col: target.column })
      await openFile(pathOf(resource), { preview: true, at: start })
      return true
    }
  })

  monaco.editor.onDidChangeMarkers(collectProblems)
  useStore.subscribe((s, previous) => {
    if (s.activeId !== previous.activeId) show()
    if (s.settings !== previous.settings || s.reading !== previous.reading) {
      editor.updateOptions(options())
      diffEditor.updateOptions({ ...options(), readOnly: true })
    }
  })
  show()
}

function show(): void {
  if (!editor) return
  if (shownId && docs.has(shownId) && !docs.get(shownId)!.original) docs.get(shownId)!.viewState = editor.saveViewState()
  const tab = activeTab()
  const doc = tab && docs.get(tab.id)
  shownId = tab?.id ?? null
  editor.setModel(doc && !doc.original ? doc.model : null)
  diffEditor.setModel(doc?.original ? { original: doc.original, modified: doc.model } : null)
  if (doc && !doc.original) editor.restoreViewState(doc.viewState)
  updateCursor()
  updateDocInfo()
}

function updateCursor(): void {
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
    viewState: null,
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
  if (dirty !== tab.dirty || (dirty && tab.preview)) patchTab(id, { dirty, preview: tab.preview && !dirty })
  clearTimeout(doc.autoSave)
  if (dirty && tab.path && get().settings['files.autoSave'])
    doc.autoSave = setTimeout(() => void save(id, { auto: true }).catch((e: Error) => notify(e.message, 'error')), 1000)
}

function disposeDoc(id: string): void {
  const doc = docs.get(id)
  if (!doc) return
  clearTimeout(doc.autoSave)
  docs.delete(id)
  if (shownId === id) {
    shownId = null
    editor.setModel(null)
    diffEditor.setModel(null)
  }
  doc.original?.dispose()
  doc.model.dispose()
}

/** Insere a aba ao lado da atual, ou no lugar da aba temporária. */
function addTab(tab: Tab): void {
  const { tabs, activeId } = get()
  const replaced = tab.preview ? tabs.find((t) => t.preview) : undefined
  const next = [...tabs]
  if (replaced) next.splice(tabs.indexOf(replaced), 1, tab)
  else next.splice(tabs.findIndex((t) => t.id === activeId) + 1 || tabs.length, 0, tab)
  set({ tabs: next, activeId: tab.id })
  if (replaced) disposeDoc(replaced.id)
}

export function activate(id: string): void {
  const tab = get().tabs.find((t) => t.id === id)
  if (tab) set({ activeId: id, ...(tab.path ? { selected: tab.path } : {}) })
}

export const pin = (id: string): void => patchTab(id, { preview: false })

function reveal({ line, col, endCol }: { line: number; col: number; endCol?: number }): void {
  editor.setSelection(new monaco.Range(line, col, line, endCol ?? col))
  editor.revealLineInCenterIfOutsideViewport(line)
}

interface OpenOptions {
  preview?: boolean
  focus?: boolean
  at?: { line: number; col: number; endCol?: number }
}

/** Lê o arquivo e prepara a aba. Devolve null se ela já foi aberta durante a leitura. */
async function loadTab(path: string, preview: boolean): Promise<Tab | null> {
  const file = await call('fs:read', path)
  if (get().tabs.some((t) => t.id === path)) return null
  const tab: Tab = { id: path, kind: file.kind, path, name: basename(path), dirty: false, preview, size: file.size }
  if (file.kind === 'image') tab.dataUrl = file.dataUrl
  if (file.kind === 'text') addDoc(path, file.text, languageOf(path), monaco.Uri.file(path), file.encoding, file.mtime)
  return tab
}

/** Abre uma aba no fim da lista sem sair do arquivo atual. */
export async function openBackground(path: string): Promise<void> {
  if (get().tabs.some((t) => t.id === path)) return pin(path)
  const tab = await loadTab(path, false)
  if (tab) set((s) => ({ tabs: [...s.tabs, tab] }))
}

// ---------------------------------------------------------------- voltar e avançar

interface Place {
  path: string
  line: number
  col: number
}
let past: Place[] = []
let future: Place[] = []

function currentPlace(): Place | null {
  const tab = activeTab()
  const position = editor.getPosition()
  return tab?.path && tab.kind === 'text' && position ? { path: tab.path, line: position.lineNumber, col: position.column } : null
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
  const { path, ...at } = target
  // Abre sem registrar um novo salto, que apagaria o caminho de volta.
  await openFile(path, { preview: !get().tabs.some((t) => t.id === path && !t.preview) })
  reveal(at)
  if (here) (direction === 'back' ? future : past).push(here)
}

export async function openFile(input: string, { preview = false, focus = true, at }: OpenOptions = {}): Promise<void> {
  const path = canonical(input)
  if (at) recordJump()
  if (!get().tabs.some((t) => t.id === path)) {
    const tab = await loadTab(path, preview)
    if (tab) addTab(tab)
  }
  activate(path)
  if (!preview) pin(path)
  if (at && docs.has(path)) reveal(at)
  if (focus) focusEditor()
}

export function newFile(): void {
  const name = `Sem título ${++untitled}`
  const id = `untitled:${untitled}`
  addDoc(id, '', 'plaintext', undefined, 'utf8', null)
  addTab({ id, kind: 'text', path: null, name, dirty: false, preview: false })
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
  if (!get().tabs.some((t) => t.id === id)) {
    const [original, modified] = await diffTexts(change, staged)
    if (!get().tabs.some((t) => t.id === id)) {
      const language = languageOf(change.path)
      const doc = addDoc(id, modified, language, undefined, 'utf8', null)
      doc.original = monaco.editor.createModel(original, language)
      addTab({
        id,
        kind: 'diff',
        path: change.path,
        name: basename(change.path),
        dirty: false,
        preview: true,
        diff: { rel: change.rel, from: change.from, staged }
      })
    }
  }
  activate(id)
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

export async function save(id = get().activeId, { auto = false } = {}): Promise<boolean> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = id ? docs.get(id) : undefined
  if (!tab || !doc || tab.kind !== 'text') return true
  if (!tab.path) return saveAs(tab.id)

  if (get().settings['editor.formatOnSave'] && !auto && id === get().activeId && !get().reading)
    await editor.getAction('editor.action.formatDocument')?.run()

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

export async function saveAs(id = get().activeId): Promise<boolean> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = id ? docs.get(id) : undefined
  if (!tab || !doc || tab.kind !== 'text') return false
  const chosen = await call('dialog:save', tab.path ?? `${tab.name}.txt`)
  if (!chosen) return false
  const path = canonical(chosen)
  if (path === tab.id) return save(tab.id)
  await call('fs:write', path, doc.model.getValue(), doc.encoding, null)
  const previous = get().tabs.find((t) => t.id === path)
  if (previous) removeTabs([previous.id])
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
  if (doc) {
    const viewState = shownId === id ? editor.saveViewState() : doc.viewState
    const text = doc.model.getValue()
    disposeDoc(id)
    const next = addDoc(path, text, languageOf(path), monaco.Uri.file(path), doc.encoding, await call('fs:mtime', path))
    next.viewState = viewState
    if (dirty) next.savedVersion = -1
  }
  set((s) => ({
    tabs: s.tabs.map((t) => (t.id === id ? { ...t, id: path, path, name: basename(path), dirty, preview: false, deleted: false } : t)),
    activeId: s.activeId === id ? path : s.activeId
  }))
}

export async function pathRenamed(from: string, to: string): Promise<void> {
  for (const tab of get().tabs)
    if (tab.path && !tab.diff && isInside(tab.path, from)) await retarget(tab.id, to + tab.path.slice(from.length), false)
}

async function reload(id: string, force = false): Promise<void> {
  const tab = get().tabs.find((t) => t.id === id)
  const doc = docs.get(id)
  if (!tab?.path || !doc || tab.diff) return
  const mtime = await call('fs:mtime', tab.path)
  if (mtime === null) return patchTab(id, { deleted: true, preview: false })
  if (tab.deleted) patchTab(id, { deleted: false })
  if (!force && (mtime === doc.mtime || get().tabs.find((t) => t.id === id)?.dirty)) return
  const file = await call('fs:read', tab.path)
  if (file.kind !== 'text' || !docs.has(id)) return
  doc.mtime = file.mtime
  doc.encoding = file.encoding
  if (doc.model.getValue() !== file.text) {
    const viewState = shownId === id ? editor.saveViewState() : null
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: file.text }], () => null)
    doc.model.setEOL(file.text.includes('\r\n') ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF)
    if (viewState) editor.restoreViewState(viewState)
  }
  doc.savedVersion = doc.model.getAlternativeVersionId()
  refreshDirty(id, doc)
}

/** Recarrega abas cujo arquivo mudou fora do editor. Sem lista, confere todas. */
export async function checkDisk(paths?: string[]): Promise<void> {
  const changed = paths && new Set(paths)
  for (const tab of get().tabs) if (tab.path && (!changed || changed.has(tab.path))) await reload(tab.id)
}

function removeTabs(ids: string[]): void {
  const { tabs, activeId } = get()
  const index = tabs.findIndex((t) => t.id === activeId)
  const left = tabs.filter((t) => !ids.includes(t.id))
  let next = activeId
  if (activeId && ids.includes(activeId))
    next = (tabs.slice(index + 1).find((t) => left.includes(t)) ?? left.at(-1))?.id ?? null
  set({ tabs: left, activeId: next })
  ids.forEach(disposeDoc)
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

export async function closeTabs(ids: string[]): Promise<boolean> {
  const tabs = get().tabs.filter((t) => ids.includes(t.id))
  moved.clear()
  if (!(await confirmDiscard(tabs))) return false
  removeTabs(ids.map((id) => moved.get(id) ?? id))
  if (get().activeId) focusEditor()
  return true
}

export function cycleTab(step: number): void {
  const { tabs, activeId } = get()
  if (tabs.length) activate(tabs[(tabs.findIndex((t) => t.id === activeId) + step + tabs.length) % tabs.length].id)
}

// ---------------------------------------------------------------- comandos do editor

export function trigger(action: string): void {
  focusEditor()
  editor.trigger('codeluma', action, null)
}

export function setLanguage(id: string): void {
  const model = editor.getModel()
  if (model) monaco.editor.setModelLanguage(model, id)
}

export function toggleEol(): void {
  const model = editor.getModel()
  if (!model || get().reading) return
  const { LF, CRLF } = monaco.editor.EndOfLineSequence
  model.pushEOL(model.getEOL() === '\n' ? CRLF : LF)
  updateDocInfo()
}

export function setIndent(insertSpaces: boolean, size: number): void {
  editor.getModel()?.updateOptions({ insertSpaces, tabSize: size, indentSize: size })
}
