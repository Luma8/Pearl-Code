import type * as lsp from 'vscode-languageserver-protocol'
import type { FsChange, LanguageServerId, LspMessage } from '../../shared/types'
import { openBackground } from './editor'
import { ensureModels, isReference, pathOf } from './models'
import { monaco } from './monaco'
import { call, get, notify, set } from './store'

type Model = monaco.editor.ITextModel
type Token = monaco.CancellationToken

const LANGUAGES: Record<LanguageServerId, string[]> = {
  typescript: ['typescript', 'javascript'],
  python: ['python'],
  luau: ['luau'],
  csharp: ['csharp']
}
const NAMES: Record<LanguageServerId, string> = { typescript: 'TypeScript', python: 'Python', luau: 'Luau', csharp: 'C#' }

const CONFIGURATION: Record<string, unknown> = {
  'python.analysis': {
    typeCheckingMode: 'basic',
    diagnosticMode: 'openFilesOnly',
    autoSearchPaths: true,
    useLibraryCodeForTypes: true
  },
  python: {}
}

const luauConfiguration = (sourcemap: string | null): unknown => ({
  platform: { type: 'roblox' },
  sourcemap: { enabled: sourcemap !== null, autogenerate: false, sourcemapFile: sourcemap ?? 'sourcemap.json' },
  // Com a sugestão por fragmento, o luau-lsp 1.71.0 perde os tipos de um módulo assim que ele é alterado.
  completion: { enableFragmentAutocomplete: false, imports: { enabled: true } }
})

/**
 * Enquanto espera a resposta de um caractere como o espaço, o Monaco ignora o que é digitado. Se ela vier
 * vazia e a palavra seguinte já estiver escrita, a lista só apareceria na próxima letra; isto a pede de novo.
 */
function suggestWordLater(model: Model, from: monaco.Position, attempts = 10): void {
  setTimeout(() => {
    const editor = monaco.editor.getEditors().find((e) => e.getModel() === model && e.hasTextFocus())
    const at = editor?.getPosition()
    if (!editor || !at || at.lineNumber !== from.lineNumber) return
    const controller = editor.getContribution('editor.contrib.suggestController') as unknown as { model: { state: number } }
    if (controller.model.state !== 0) return attempts > 1 ? suggestWordLater(model, from, attempts - 1) : undefined
    const { word, startColumn } = model.getWordUntilPosition(at)
    if (word && startColumn === from.column) editor.trigger('pearl', 'editor.action.triggerSuggest', { auto: true })
  }, 60)
}

/** A pessoa preferiu não ativar esta linguagem: não é um erro. */
class Declined extends Error {}

// ---------------------------------------------------------------- conversões

const toPosition = (p: monaco.IPosition): lsp.Position => ({ line: p.lineNumber - 1, character: p.column - 1 })
const toRange = (r: monaco.IRange): lsp.Range => ({
  start: { line: r.startLineNumber - 1, character: r.startColumn - 1 },
  end: { line: r.endLineNumber - 1, character: r.endColumn - 1 }
})
const fromRange = (r: lsp.Range): monaco.IRange => ({
  startLineNumber: r.start.line + 1,
  startColumn: r.start.character + 1,
  endLineNumber: r.end.line + 1,
  endColumn: r.end.character + 1
})
const fromEdit = (e: lsp.TextEdit): monaco.languages.TextEdit => ({ range: fromRange(e.range), text: e.newText })

function fromMarkup(value: lsp.Hover['contents'] | undefined): monaco.IMarkdownString[] {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(fromMarkup)
  if (typeof value === 'string') return [{ value }]
  if ('language' in value) return [{ value: `\`\`\`${value.language}\n${value.value}\n\`\`\`` }]
  // Texto puro não pode ser interpretado como Markdown.
  return [{ value: value.kind === 'plaintext' ? `\`\`\`text\n${value.value}\n\`\`\`` : value.value }]
}

const K = monaco.languages.CompletionItemKind
// Na ordem numérica do protocolo, a partir de 1.
const COMPLETION_KINDS = [
  K.Text, K.Method, K.Function, K.Constructor, K.Field, K.Variable, K.Class, K.Interface, K.Module, K.Property, K.Unit,
  K.Value, K.Enum, K.Keyword, K.Snippet, K.Color, K.File, K.Reference, K.Folder, K.EnumMember, K.Constant, K.Struct,
  K.Event, K.Operator, K.TypeParameter
]
const S = monaco.MarkerSeverity
const SEVERITIES = [S.Error, S.Error, S.Warning, S.Info, S.Hint]

/**
 * O C# não sabe que o Unity chama os métodos sozinho e preenche os campos pelo Inspector. Seguir as dicas
 * de "não usado" (IDE0051) e de "tornar somente leitura" (IDE0044) quebraria o jogo.
 */
const misleading = (d: lsp.Diagnostic): boolean => !!get().unity && /^IDE00(44|51)$/.test(String(d.code))

const fromDiagnostic = (d: lsp.Diagnostic): monaco.editor.IMarkerData => ({
  ...fromRange(d.range),
  message: typeof d.message === 'string' ? d.message : d.message.value,
  severity: SEVERITIES[d.severity ?? 1],
  source: d.source,
  code: d.code === undefined ? undefined : String(d.code),
  // O servidor de C# também manda marcas próprias, que o editor não conhece.
  tags: d.tags?.filter((tag) => tag === 1 || tag === 2) as monaco.MarkerTag[] | undefined
})

/** "typescript" não distingue JSX; o servidor precisa saber. */
function languageIdOf(model: Model): string {
  const path = model.uri.path.toLowerCase()
  const react = path.endsWith('.tsx') || path.endsWith('.jsx') ? 'react' : ''
  return model.getLanguageId() + react
}

// ---------------------------------------------------------------- cliente

interface Pending {
  resolve: (value: never) => void
  reject: (error: Error) => void
}

class Client {
  private handle: number | null = null
  private nextRequest = 1
  private pending = new Map<number, Pending>()
  private disposables: monaco.IDisposable[] = []
  private documents = new Map<Model, { uri: string; languageId: string; listener: monaco.IDisposable }>()
  private diagnosticsTimer: ReturnType<typeof setTimeout> | undefined
  private capabilities: lsp.ServerCapabilities = {}
  /** Diagnósticos originais, que o servidor pede de volta para sugerir correções. */
  private diagnostics = new Map<string, lsp.Diagnostic[]>()
  private stopped = false
  private configuration = CONFIGURATION
  private sourcemap: string | null = null
  private sourcemapTimer: ReturnType<typeof setTimeout> | undefined
  readonly ready: Promise<void>
  private markLoaded = (): void => {}
  /** O servidor de C# responde logo, mas só entende o código depois de carregar os projetos. */
  readonly loaded = new Promise<void>((resolve) => (this.markLoaded = resolve))

  constructor(readonly server: LanguageServerId) {
    this.ready = this.start()
  }

  private async start(): Promise<void> {
    const { root } = get()
    if (this.server === 'luau') await this.refreshSourcemap()
    const handle = await call('lsp:start', this.server)
    if (handle === null) throw new Declined()
    if (this.stopped) return void call('lsp:stop', handle)
    this.handle = handle
    clients.set(handle, this)

    const folder = root ? monaco.Uri.file(root).toString() : null
    const markup: lsp.MarkupKind[] = ['markdown', 'plaintext']
    const params: lsp.InitializeParams = {
      processId: null,
      rootUri: folder,
      workspaceFolders: folder ? [{ uri: folder, name: folder }] : null,
      locale: 'pt-br',
      capabilities: {
        workspace: {
          configuration: true,
          workspaceFolders: true,
          didChangeWatchedFiles: { dynamicRegistration: true },
          workspaceEdit: { documentChanges: true }
        },
        textDocument: {
          synchronization: { didSave: true },
          hover: { contentFormat: markup },
          completion: {
            contextSupport: true,
            completionItem: {
              snippetSupport: true,
              documentationFormat: markup,
              insertReplaceSupport: true,
              labelDetailsSupport: true,
              deprecatedSupport: true,
              commitCharactersSupport: true,
              resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] }
            }
          },
          signatureHelp: { contextSupport: true, signatureInformation: { documentationFormat: markup, activeParameterSupport: true, parameterInformation: { labelOffsetSupport: true } } },
          definition: { linkSupport: true },
          typeDefinition: { linkSupport: true },
          implementation: { linkSupport: true },
          references: {},
          documentHighlight: {},
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
          formatting: {},
          rename: { prepareSupport: true },
          codeAction: {
            codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor', 'source'] } },
            dataSupport: true,
            resolveSupport: { properties: ['edit'] }
          },
          publishDiagnostics: { tagSupport: { valueSet: [1, 2] } },
          diagnostic: {}
        }
      }
    }
    const { capabilities } = await this.request<lsp.InitializeResult>('initialize', params)
    this.capabilities = capabilities
    this.notify('initialized', {})
    for (const model of monaco.editor.getModels()) this.open(model)
    this.registerProviders()
    if (this.server !== 'csharp') this.markLoaded()
  }

  /** Refaz o mapa do projeto de Roblox e avisa o servidor, que resolve os `require` por ele. */
  private async refreshSourcemap(): Promise<void> {
    try {
      this.sourcemap = await call('roblox:sourcemap')
    } catch (error) {
      notify(`O Rojo não conseguiu ler o projeto: ${(error as Error).message}`, 'error')
    }
    this.configuration = { 'luau-lsp': luauConfiguration(this.sourcemap) }
    if (!this.sourcemap || this.handle === null) return
    // O servidor ignora avisos sobre arquivos fora da pasta; reler a configuração faz ele reler o mapa.
    this.notify('workspace/didChangeConfiguration', { settings: null })
    this.refreshDiagnostics()
  }

  projectFilesChanged(changes: FsChange['changes']): void {
    // Editar um script não muda o mapa; criar, apagar ou mexer no arquivo de projeto muda.
    const moved = changes.some((c) => (c.type !== 'changed' && !/[\\/]\.git([\\/]|$)/.test(c.path)) || c.path.endsWith('.project.json'))
    if (this.server !== 'luau' || !moved) return
    clearTimeout(this.sourcemapTimer)
    this.sourcemapTimer = setTimeout(() => void this.refreshSourcemap(), 400)
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.diagnosticsTimer)
    clearTimeout(this.sourcemapTimer)
    this.disposables.forEach((d) => d.dispose())
    for (const [model, { listener }] of this.documents) {
      listener.dispose()
      if (!model.isDisposed()) monaco.editor.setModelMarkers(model, `lsp:${this.server}`, [])
    }
    this.documents.clear()
    for (const { reject } of this.pending.values()) reject(new Error('O servidor de linguagem foi encerrado.'))
    this.pending.clear()
    if (this.handle !== null) {
      clients.delete(this.handle)
      void call('lsp:stop', this.handle)
    }
  }

  // ---- mensagens

  notify(method: string, params: unknown): void {
    if (this.handle !== null && !this.stopped) void call('lsp:send', this.handle, { method, params })
  }

  request<T>(method: string, params: unknown, token?: Token): Promise<T> {
    if (this.handle === null || this.stopped) return Promise.reject(new Error('Servidor de linguagem indisponível.'))
    const id = this.nextRequest++
    void call('lsp:send', this.handle, { id, method, params })
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      token?.onCancellationRequested(() => {
        if (!this.pending.delete(id)) return
        this.notify('$/cancelRequest', { id })
        reject(new Error('cancelado'))
      })
    })
  }

  receive({ id, method, params, result, error }: LspMessage): void {
    if (method === undefined) {
      const pending = this.pending.get(id as number)
      this.pending.delete(id as number)
      if (error) pending?.reject(new Error(error.message))
      else pending?.resolve(result as never)
      return
    }
    if (method === 'textDocument/publishDiagnostics') this.show(params as lsp.PublishDiagnosticsParams)
    else if (method === 'workspace/projectInitializationComplete') {
      this.markLoaded()
      this.refreshDiagnostics()
    }
    if (id === undefined || id === null) return

    // Pedidos do servidor: precisam de resposta mesmo quando não há o que fazer.
    let answer: unknown = null
    if (method === 'workspace/configuration')
      answer = (params as lsp.ConfigurationParams).items.map((item) => this.configuration[item.section ?? ''] ?? null)
    else if (method === 'workspace/applyEdit') answer = { applied: false }
    else if (method === 'workspace/diagnostic/refresh') this.refreshDiagnostics()
    if (this.handle !== null) void call('lsp:send', this.handle, { id, result: answer })
  }

  // ---- documentos

  private handles(model: Model): boolean {
    return model.uri.scheme === 'file' && !isReference(model) && LANGUAGES[this.server].includes(model.getLanguageId())
  }

  open(model: Model): void {
    if (this.documents.has(model) || !this.handles(model)) return
    const uri = model.uri.toString()
    const listener = model.onDidChangeContent((event) => {
      this.notify('textDocument/didChange', {
        textDocument: { uri, version: model.getVersionId() },
        contentChanges: event.changes.map((c) => ({ range: toRange(c.range), text: c.text }))
      })
      this.refreshDiagnostics()
    })
    const languageId = languageIdOf(model)
    this.documents.set(model, { uri, languageId, listener })
    this.notify('textDocument/didOpen', {
      textDocument: { uri, languageId, version: model.getVersionId(), text: model.getValue() }
    })
    this.refreshDiagnostics()
  }

  close(model: Model): void {
    const document = this.documents.get(model)
    if (!document) return
    document.listener.dispose()
    this.documents.delete(model)
    this.diagnostics.delete(document.uri)
    if (!model.isDisposed()) monaco.editor.setModelMarkers(model, `lsp:${this.server}`, [])
    this.notify('textDocument/didClose', { textDocument: { uri: document.uri } })
  }

  // ---- erros e avisos

  private show({ uri, diagnostics }: { uri: string; diagnostics: lsp.Diagnostic[] }): void {
    const key = monaco.Uri.parse(uri).toString()
    const model = [...this.documents].find(([, d]) => d.uri === key)?.[0]
    if (!model) return
    this.diagnostics.set(key, diagnostics)
    monaco.editor.setModelMarkers(model, `lsp:${this.server}`, diagnostics.filter((d) => !misleading(d)).map(fromDiagnostic))
  }

  /** Mudar um arquivo pode criar erros em outro, então todos os abertos são conferidos. */
  refreshDiagnostics(): void {
    if (!this.capabilities.diagnosticProvider) return
    clearTimeout(this.diagnosticsTimer)
    this.diagnosticsTimer = setTimeout(() => {
      for (const [model, { uri }] of this.documents) {
        const version = model.getVersionId()
        this.request<lsp.DocumentDiagnosticReport>('textDocument/diagnostic', { textDocument: { uri } }).then(
          (report) => {
            if (report.kind === 'full' && !model.isDisposed() && model.getVersionId() === version)
              this.show({ uri, diagnostics: report.items })
          },
          () => {}
        )
      }
    }, 300)
  }

  // ---- recursos do editor

  /** Pedido sobre uma posição; devolve null se o modelo não é deste servidor ou se algo falhar. */
  private async at<T>(method: string, model: Model, position: monaco.IPosition, token?: Token, extra = {}): Promise<T | null> {
    const document = this.documents.get(model)
    if (!document) return null
    const params = { textDocument: { uri: document.uri }, position: toPosition(position), ...extra }
    return this.request<T>(method, params, token).catch(() => null)
  }

  private async locations(result: lsp.Definition | lsp.LocationLink[] | null): Promise<monaco.languages.LocationLink[]> {
    const links = (result ? [result].flat() : []).map((item) =>
      'targetUri' in item
        ? {
            uri: monaco.Uri.parse(item.targetUri),
            range: fromRange(item.targetRange),
            targetSelectionRange: fromRange(item.targetSelectionRange),
            originSelectionRange: item.originSelectionRange && fromRange(item.originSelectionRange)
          }
        : { uri: monaco.Uri.parse(item.uri), range: fromRange(item.range) }
    )
    const available = await ensureModels(links.map((l) => l.uri))
    return links.filter((l) => available.has(l.uri.toString()))
  }

  /**
   * O Monaco só edita modelos existentes. Os outros arquivos abrem como abas não salvas,
   * para a pessoa conferir (e poder desfazer) antes de gravar.
   */
  private async workspaceEdit(edit: lsp.WorkspaceEdit): Promise<monaco.languages.WorkspaceEdit> {
    const byUri = new Map<string, lsp.TextEdit[]>(Object.entries(edit.changes ?? {}))
    for (const change of edit.documentChanges ?? []) {
      if (!('textDocument' in change)) throw new Error('Esta ação cria ou move arquivos, o que ainda não é possível.')
      const edits = change.edits.filter((e): e is lsp.TextEdit => 'newText' in e)
      byUri.set(change.textDocument.uri, [...(byUri.get(change.textDocument.uri) ?? []), ...edits])
    }
    const edits: monaco.languages.IWorkspaceTextEdit[] = []
    for (const [raw, changes] of byUri) {
      const uri = monaco.Uri.parse(raw)
      await openBackground(pathOf(uri))
      for (const change of changes) edits.push({ resource: uri, versionId: undefined, textEdit: fromEdit(change) })
    }
    if (byUri.size > 1) notify(`${byUri.size} arquivos alterados. Confira e use "Salvar tudo" para gravar.`)
    return { edits }
  }

  private registerProviders(): void {
    const { languages } = monaco
    const selector = LANGUAGES[this.server]
    const c = this.capabilities
    const add = (disposable: monaco.IDisposable): void => void this.disposables.push(disposable)

    if (c.completionProvider) {
      add(
        languages.registerCompletionItemProvider(selector, {
          triggerCharacters: c.completionProvider.triggerCharacters,
          provideCompletionItems: async (model, position, context, token) => {
            const result = await this.at<lsp.CompletionList | lsp.CompletionItem[]>('textDocument/completion', model, position, token, {
              context: { triggerKind: context.triggerKind + 1, triggerCharacter: context.triggerCharacter }
            })
            if (!result) {
              if (context.triggerCharacter) suggestWordLater(model, position)
              return { suggestions: [] }
            }
            const items = Array.isArray(result) ? result : result.items
            const word = model.getWordUntilPosition(position)
            const fallback = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, position.column)
            return {
              incomplete: !Array.isArray(result) && result.isIncomplete,
              suggestions: items.map((item) => this.completion(item, fallback))
            }
          },
          resolveCompletionItem: async (item, token) => {
            const { source } = item as { source?: lsp.CompletionItem }
            if (!source || !c.completionProvider!.resolveProvider) return item
            const full = await this.request<lsp.CompletionItem>('completionItem/resolve', source, token).catch(() => null)
            if (!full) return item
            return {
              ...item,
              detail: full.detail ?? item.detail,
              documentation: fromMarkup(full.documentation)[0],
              additionalTextEdits: full.additionalTextEdits?.map(fromEdit) ?? item.additionalTextEdits
            }
          }
        })
      )
    }

    if (c.hoverProvider)
      add(
        languages.registerHoverProvider(selector, {
          provideHover: async (model, position, token) => {
            const hover = await this.at<lsp.Hover>('textDocument/hover', model, position, token)
            if (!hover) return null
            return { contents: fromMarkup(hover.contents), range: hover.range && fromRange(hover.range) }
          }
        })
      )

    if (c.signatureHelpProvider)
      add(
        languages.registerSignatureHelpProvider(selector, {
          signatureHelpTriggerCharacters: c.signatureHelpProvider.triggerCharacters,
          signatureHelpRetriggerCharacters: c.signatureHelpProvider.retriggerCharacters,
          provideSignatureHelp: async (model, position, token, context) => {
            const help = await this.at<lsp.SignatureHelp>('textDocument/signatureHelp', model, position, token, {
              context: { triggerKind: context.triggerKind, triggerCharacter: context.triggerCharacter, isRetrigger: context.isRetrigger }
            })
            if (!help?.signatures.length) return null
            return {
              value: {
                activeSignature: help.activeSignature ?? 0,
                activeParameter: help.activeParameter ?? help.signatures[help.activeSignature ?? 0]?.activeParameter ?? 0,
                signatures: help.signatures.map((s) => ({
                  label: s.label,
                  documentation: fromMarkup(s.documentation)[0],
                  parameters: (s.parameters ?? []).map((p) => ({ label: p.label, documentation: fromMarkup(p.documentation)[0] }))
                }))
              },
              dispose: () => {}
            }
          }
        })
      )

    if (c.definitionProvider)
      add(
        languages.registerDefinitionProvider(selector, {
          provideDefinition: async (model, position, token) =>
            this.locations(await this.at('textDocument/definition', model, position, token))
        })
      )
    if (c.typeDefinitionProvider)
      add(
        languages.registerTypeDefinitionProvider(selector, {
          provideTypeDefinition: async (model, position, token) =>
            this.locations(await this.at('textDocument/typeDefinition', model, position, token))
        })
      )
    if (c.implementationProvider)
      add(
        languages.registerImplementationProvider(selector, {
          provideImplementation: async (model, position, token) =>
            this.locations(await this.at('textDocument/implementation', model, position, token))
        })
      )
    if (c.referencesProvider)
      add(
        languages.registerReferenceProvider(selector, {
          provideReferences: async (model, position, context, token) =>
            this.locations(await this.at('textDocument/references', model, position, token, { context }))
        })
      )

    if (c.documentHighlightProvider)
      add(
        languages.registerDocumentHighlightProvider(selector, {
          provideDocumentHighlights: async (model, position, token) => {
            const marks = await this.at<lsp.DocumentHighlight[]>('textDocument/documentHighlight', model, position, token)
            return marks?.map((m) => ({ range: fromRange(m.range), kind: (m.kind ?? 1) - 1 })) ?? null
          }
        })
      )

    if (c.documentSymbolProvider)
      add(
        languages.registerDocumentSymbolProvider(selector, {
          provideDocumentSymbols: async (model, token) => {
            const symbols = await this.at<lsp.DocumentSymbol[]>('textDocument/documentSymbol', model, { lineNumber: 1, column: 1 }, token)
            const convert = (s: lsp.DocumentSymbol): monaco.languages.DocumentSymbol => ({
              name: s.name,
              detail: s.detail ?? '',
              kind: (s.kind - 1) as monaco.languages.SymbolKind,
              tags: [],
              range: fromRange(s.range),
              selectionRange: fromRange(s.selectionRange),
              children: s.children?.map(convert)
            })
            return symbols?.filter((s) => s.range).map(convert) ?? []
          }
        })
      )

    if (c.documentFormattingProvider)
      add(
        languages.registerDocumentFormattingEditProvider(selector, {
          provideDocumentFormattingEdits: async (model, options, token) => {
            const edits = await this.at<lsp.TextEdit[]>('textDocument/formatting', model, { lineNumber: 1, column: 1 }, token, { options })
            return edits?.map(fromEdit) ?? null
          }
        })
      )

    if (c.renameProvider)
      add(
        languages.registerRenameProvider(selector, {
          resolveRenameLocation: async (model, position, token) => {
            const refuse = { range: new monaco.Range(1, 1, 1, 1), text: '', rejectReason: 'Este item não pode ser renomeado.' }
            const word = model.getWordAtPosition(position)
            const here = word && {
              range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
              text: word.word
            }
            if (typeof c.renameProvider !== 'object' || !c.renameProvider.prepareProvider) return here ?? refuse
            const result = await this.at<lsp.PrepareRenameResult>('textDocument/prepareRename', model, position, token)
            if (!result) return refuse
            if ('defaultBehavior' in result) return here ?? refuse
            const range = fromRange('range' in result ? result.range : result)
            return { range, text: 'placeholder' in result ? result.placeholder : model.getValueInRange(range) }
          },
          provideRenameEdits: async (model, position, newName, token) => {
            const edit = await this.at<lsp.WorkspaceEdit>('textDocument/rename', model, position, token, { newName })
            return edit ? this.workspaceEdit(edit) : { edits: [], rejectReason: 'O servidor não conseguiu renomear este item.' }
          }
        })
      )

    if (c.codeActionProvider) {
      const resolves = typeof c.codeActionProvider === 'object' && c.codeActionProvider.resolveProvider
      type Action = monaco.languages.CodeAction & { source?: lsp.CodeAction }
      add(
        languages.registerCodeActionProvider(selector, {
          provideCodeActions: async (model, range, context, token) => {
            const document = this.documents.get(model)
            if (!document) return null
            const touching = (this.diagnostics.get(document.uri) ?? []).filter((d) => monaco.Range.areIntersectingOrTouching(fromRange(d.range), range))
            const actions = await this.request<(lsp.CodeAction | lsp.Command)[] | null>(
              'textDocument/codeAction',
              {
                textDocument: { uri: document.uri },
                range: toRange(range),
                context: { diagnostics: touching, only: context.only ? [context.only] : undefined, triggerKind: context.trigger }
              },
              token
            ).catch(() => null)
            return {
              // Sem "edit" ainda: converter abriria os arquivos só por mostrar a lâmpada.
              actions: (actions ?? [])
                .filter((a): a is lsp.CodeAction => ('edit' in a && !!a.edit) || (!!resolves && 'data' in a))
                .map((a): Action => ({ title: a.title, kind: a.kind, isPreferred: a.isPreferred, source: a })),
              dispose: () => {}
            }
          },
          resolveCodeAction: async (action: Action, token) => {
            const { source } = action
            if (!source) return action
            const full = source.edit ? source : await this.request<lsp.CodeAction>('codeAction/resolve', source, token)
            return full.edit ? { ...action, edit: await this.workspaceEdit(full.edit) } : action
          }
        })
      )
    }
  }

  private completion(item: lsp.CompletionItem, fallback: monaco.IRange): monaco.languages.CompletionItem {
    const edit = item.textEdit
    const range = !edit
      ? fallback
      : 'range' in edit
        ? fromRange(edit.range)
        : { insert: fromRange(edit.insert), replace: fromRange(edit.replace) }
    const result: monaco.languages.CompletionItem & { source: lsp.CompletionItem } = {
      label: item.labelDetails ? { label: item.label, ...item.labelDetails } : item.label,
      kind: COMPLETION_KINDS[(item.kind ?? 1) - 1] ?? K.Text,
      insertText: edit?.newText ?? item.insertText ?? item.label,
      insertTextRules: item.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
      range,
      sortText: item.sortText,
      filterText: item.filterText,
      preselect: item.preselect,
      commitCharacters: item.commitCharacters,
      detail: item.detail,
      documentation: fromMarkup(item.documentation)[0],
      additionalTextEdits: item.additionalTextEdits?.map(fromEdit),
      tags: item.deprecated || item.tags?.length ? [monaco.languages.CompletionItemTag.Deprecated] : undefined,
      source: item
    }
    return result
  }
}

// ---------------------------------------------------------------- ciclo de vida

const clients = new Map<number, Client>()
const active = new Map<LanguageServerId, Client>()
const crashes = new Map<LanguageServerId, number[]>()

const setStatus = (server: LanguageServerId, status: 'starting' | 'ready' | 'failed'): void =>
  set((s) => ({ languageServers: { ...s.languageServers, [server]: status } }))

function ensure(server: LanguageServerId): Client {
  const existing = active.get(server)
  if (existing) return existing
  const client = new Client(server)
  active.set(server, client)
  setStatus(server, 'starting')
  client.ready.then(() => client.loaded).then(
    () => active.get(server) === client && setStatus(server, 'ready'),
    (error: Error) => {
      if (active.get(server) !== client) return
      setStatus(server, 'failed')
      if (error instanceof Declined) return notify(`${NAMES[server]} ficou só com as cores. Para ativar depois, use "C#: ativar nesta pasta".`)
      notify(`A inteligência de código para ${NAMES[server]} não iniciou: ${error.message}`, 'error')
    }
  )
  return client
}

const serverFor = (model: Model): LanguageServerId | undefined =>
  (Object.keys(LANGUAGES) as LanguageServerId[]).find((id) => LANGUAGES[id].includes(model.getLanguageId()))

function track(model: Model): void {
  const server = model.uri.scheme === 'file' && !isReference(model) && serverFor(model)
  if (!server) return
  const client = ensure(server)
  void client.ready.then(() => !model.isDisposed() && client.open(model)).catch(() => {})
}

/** Reinicia tudo, por exemplo ao trocar de pasta ou depois de instalar dependências. */
export function restartLanguageServers(): void {
  for (const client of active.values()) client.stop()
  active.clear()
  set({ languageServers: {} })
  monaco.editor.getModels().forEach(track)
}

/** Pergunta de novo sobre o C#, para quem recusou antes ou acabou de instalar o .NET. */
export async function enableCsharp(): Promise<void> {
  await call('csharp:askAgain')
  active.get('csharp')?.stop()
  active.delete('csharp')
  if (!monaco.editor.getModels().some((m) => m.getLanguageId() === 'csharp')) return notify('Abra um arquivo .cs para ativar o C#.')
  monaco.editor.getModels().forEach(track)
}

let reinstallTimer: ReturnType<typeof setTimeout>
export function filesChanged({ changes, overflow }: FsChange): void {
  if (!active.size) return
  const installed = changes.some((c) => c.type !== 'changed' && /[\\/]node_modules([\\/]|$)/.test(c.path))
  if (overflow || installed) {
    // Mudanças demais para relatar uma a uma; espera a instalação terminar.
    clearTimeout(reinstallTimer)
    reinstallTimer = setTimeout(restartLanguageServers, 2500)
    return
  }
  if (!changes.length) return
  const types = { created: 1, changed: 2, deleted: 3 }
  const params = { changes: changes.map((c) => ({ uri: monaco.Uri.file(c.path).toString(), type: types[c.type] })) }
  for (const client of active.values()) {
    client.notify('workspace/didChangeWatchedFiles', params)
    client.projectFilesChanged(changes)
    client.refreshDiagnostics()
  }
}

export interface ProjectSymbol {
  name: string
  container?: string
  path: string
  line: number
  col: number
}

/** Busca funções, classes e variáveis pelo nome no projeto todo. */
export async function projectSymbols(query: string): Promise<ProjectSymbol[]> {
  const results = await Promise.all(
    [...active.values()].map((client) =>
      client.ready
        .then(() => client.request<(lsp.SymbolInformation | lsp.WorkspaceSymbol)[] | null>('workspace/symbol', { query }))
        .catch(() => null)
    )
  )
  return results.flatMap((list) =>
    (list ?? []).flatMap((s) => {
      const uri = monaco.Uri.parse(s.location.uri)
      if (uri.scheme !== 'file') return []
      const start = 'range' in s.location ? s.location.range.start : { line: 0, character: 0 }
      return [{ name: s.name, container: s.containerName, path: pathOf(uri), line: start.line + 1, col: start.character + 1 }]
    })
  )
}

export function connectLanguageServers(): void {
  window.pearl.on('lsp:message', ({ id, message }) => clients.get(id)?.receive(message))
  window.pearl.on('lsp:exit', (id) => {
    const client = clients.get(id)
    if (!client) return
    client.stop()
    active.delete(client.server)
    // Reabre sozinho, mas desiste se ele cair várias vezes seguidas.
    const recent = [...(crashes.get(client.server) ?? []), Date.now()].filter((t) => Date.now() - t < 180_000)
    crashes.set(client.server, recent)
    if (recent.length <= 3) return monaco.editor.getModels().forEach(track)
    setStatus(client.server, 'failed')
    notify(`A inteligência de código para ${NAMES[client.server]} parou várias vezes. Use "Reiniciar inteligência de código" para tentar de novo.`, 'error')
  })
  monaco.editor.onDidCreateModel(track)
  monaco.editor.onWillDisposeModel((model) => active.forEach((client) => client.close(model)))
  monaco.editor.onDidChangeModelLanguage(({ model }) => {
    active.forEach((client) => client.close(model))
    track(model)
  })
}
