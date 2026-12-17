/** Sugestões, cores e avisos nos arquivos UXML e USS. */
import { monaco } from '../monaco'
import { pathOf } from '../models'
import { basename, dirname } from '../store'
import { attributesOf, ELEMENTS, INSTEAD, isColor, PROPERTIES, PSEUDOS } from './catalog'
import { loadText, projectFiles, projectScreens, sheetsFor, sources } from './files'
import { sheetOf, uxmlOf } from './screen'
import { parseUss } from './uss'
import { attribute, writingAt, type UxmlNode } from './uxml'

const { CompletionItemKind: Kind, CompletionItemInsertTextRule: Rule } = monaco.languages
type Suggestion = monaco.languages.CompletionItem
type Model = monaco.editor.ITextModel

interface Idea extends Partial<Suggestion> {
  label: string
}

function suggestions(position: monaco.Position, typed: string, ideas: Idea[]): monaco.languages.CompletionList {
  const range = new monaco.Range(position.lineNumber, position.column - typed.length, position.lineNumber, position.column)
  const seen = new Set<string>()
  return {
    suggestions: ideas
      .filter(({ label }) => !seen.has(label) && seen.add(label))
      .map((idea) => ({ kind: Kind.Value, insertText: idea.label, range, ...idea }))
  }
}
const snippet = { insertTextRules: Rule.InsertAsSnippet }
/** Reabre a lista logo depois de inserir, para escolher o valor. */
const again = { command: { id: 'editor.action.triggerSuggest', title: '' } }

// ---------------------------------------------------------------- USS

/** Classes e variáveis declaradas nas folhas, com o arquivo de cada uma. */
function declared(sheets: string[]): { classes: Map<string, string>; variables: Map<string, { value: string; file: string }> } {
  const classes = new Map<string, string>()
  const variables = new Map<string, { value: string; file: string }>()
  for (const path of sheets) {
    const text = sources.text(path)
    if (text === null) continue
    for (const rule of sheetOf(path, text).rules) {
      for (const selector of rule.selectors) for (const part of selector.parts) for (const name of part.classes) classes.set(name, basename(path))
      for (const { name, value } of rule.declarations) if (name.startsWith('--')) variables.set(name, { value, file: basename(path) })
    }
  }
  return { classes, variables }
}

const propertyIdeas = (after: string): Idea[] =>
  [...PROPERTIES.keys()].map((name) => ({
    label: name,
    kind: Kind.Property,
    insertText: `${name}: $0${after}`,
    sortText: name.startsWith('-unity') ? `~${name}` : name,
    ...snippet,
    ...again
  }))

async function valueIdeas(path: string, property: string): Promise<Idea[]> {
  const { variables } = declared(await sheetsFor(path))
  const color = isColor(property)
  const looksLikeColor = (value: string): boolean => /^(#|rgba?\()/.test(value)
  return [
    ...(PROPERTIES.get(property) ?? []).map((value, i): Idea =>
      value.endsWith('()')
        ? { label: value, kind: Kind.Function, insertText: value === 'url()' ? 'url("$0")' : `${value.slice(0, -1)}$0)`, sortText: `1${i}`, ...snippet }
        : { label: value, sortText: `1${String(i).padStart(2, '0')}` }
    ),
    ...[...variables].map(([name, { value, file }]): Idea => ({
      label: `var(${name})`,
      kind: looksLikeColor(value) ? Kind.Color : Kind.Variable,
      detail: value,
      documentation: looksLikeColor(value) ? value : file,
      filterText: `var(${name}) ${name}`,
      // Em uma propriedade de cor, as variáveis de cor vêm primeiro.
      sortText: `${color === looksLikeColor(value) ? 0 : 2}${name}`
    })),
    ...(color ? ['#', 'rgb()', 'rgba()'].map((label): Idea => ({ label, kind: Kind.Color, insertText: label.replace('()', '($0)'), sortText: '3', ...snippet })) : []),
    { label: 'initial', sortText: '9' }
  ]
}

/** Classes usadas nas telas que ligam esta folha; sem nenhuma, as de todo o projeto. */
async function usedClasses(path: string): Promise<Map<string, string>> {
  const screens = await projectScreens()
  const linked = screens.filter((s) => s.uses.has(path))
  const found = new Map<string, string>()
  for (const screen of linked.length ? linked : screens) {
    const visit = (node: UxmlNode): void => {
      for (const name of attribute(node, 'class')?.split(/\s+/) ?? []) if (name) found.set(name, basename(screen.path))
      node.children.forEach(visit)
    }
    const { root } = uxmlOf(screen.path, sources.text(screen.path) ?? '')
    if (root) visit(root)
  }
  return found
}

async function completeUss(model: Model, position: monaco.Position): Promise<monaco.languages.CompletionList | null> {
  const path = pathOf(model.uri)
  const before = model.getValueInRange(new monaco.Range(1, 1, position.lineNumber, position.column)).replace(/\/\*[\s\S]*?\*\//g, ' ')
  if (before.lastIndexOf('/*') > before.lastIndexOf('*/')) return null
  if (before.lastIndexOf('{') > before.lastIndexOf('}')) {
    const statement = before.slice(Math.max(before.lastIndexOf('{'), before.lastIndexOf(';')) + 1)
    return completeDeclaration(path, statement, position)
  }
  const selector = before.slice(before.lastIndexOf('}') + 1)
  const token = /[.#:]?[\w-]*$/.exec(selector)![0]
  const typed = token.replace(/^[.#:]/, '')
  if (token[0] === ':') return suggestions(position, typed, PSEUDOS.map((label) => ({ label, kind: Kind.Keyword })))
  if (token[0] === '#') return null
  const classes = [...(await usedClasses(path))].map(([name, file]): Idea => ({ label: `.${name}`, kind: Kind.Class, detail: file }))
  const types = Object.keys(ELEMENTS).map((label): Idea => ({ label, kind: Kind.Struct, sortText: `~${label}` }))
  return suggestions(position, token, token[0] === '.' ? classes : [...classes, ...types])
}

async function completeDeclaration(path: string, statement: string, position: monaco.Position, end = ';'): Promise<monaco.languages.CompletionList | null> {
  const colon = statement.indexOf(':')
  if (colon < 0) {
    const typed = /[\w-]*$/.exec(statement)![0]
    return statement.trim() === typed ? suggestions(position, typed, propertyIdeas(end)) : null
  }
  if (/url\([^)]*$/.test(statement)) {
    const typed = /["'(]([^"'(]*)$/.exec(statement)?.[1] ?? ''
    return suggestions(position, typed, await fileIdeas(/font/.test(statement.slice(0, colon)) ? /\.(ttf|otf)$/i : /\.(png|jpe?g|tga|psd)$/i))
  }
  const typed = /[\w#(-]*$/.exec(statement)![0]
  return suggestions(position, typed, await valueIdeas(path, statement.slice(0, colon).trim().toLowerCase()))
}

/** Arquivos do projeto no formato que o Unity usa: a partir de /Assets. */
async function fileIdeas(pattern: RegExp): Promise<Idea[]> {
  return (await projectFiles())
    .filter((path) => pattern.test(path))
    .flatMap((path) => {
      const index = path.search(/[\\/]Assets[\\/]/)
      const label = path.slice(index).replace(/\\/g, '/')
      return index < 0 ? [] : [{ label, kind: Kind.File, insertText: label.replace(/ /g, '%20'), filterText: `${basename(path)} ${label}` }]
    })
}

// ---------------------------------------------------------------- UXML

/** Prefixos declarados no arquivo, do namespace do Unity e dos outros. */
function prefixes(text: string): { unity: string; others: [prefix: string, space: string][] } {
  const all = [...text.matchAll(/\bxmlns(?::([\w.-]+))?\s*=\s*"([^"]*)"/g)].map((m): [string, string] => [m[1] ? `${m[1]}:` : '', m[2]])
  return {
    unity: all.find(([, space]) => space === 'UnityEngine.UIElements')?.[0] ?? '',
    others: all.filter(([prefix, space]) => prefix && !/^UnityE(ngine|ditor)\b/.test(space))
  }
}

/** Componentes próprios já usados em alguma tela: nome com prefixo → atributos vistos. */
async function customElements(others: [string, string][]): Promise<Map<string, Set<string>>> {
  const found = new Map<string, Set<string>>()
  for (const { path } of await projectScreens()) {
    const visit = (node: UxmlNode): void => {
      const prefix = others.find(([, space]) => space === node.space)?.[0]
      if (prefix) {
        const name = prefix + node.type
        const known = found.get(name) ?? new Set<string>()
        node.attributes.forEach((a) => known.add(a.name))
        found.set(name, known)
      }
      node.children.forEach(visit)
    }
    const { root } = uxmlOf(path, sources.text(path) ?? '')
    if (root) visit(root)
  }
  return found
}

/** Elementos que guardam outros dentro e por isso abrem em duas etiquetas. */
const CONTAINERS = new Set('VisualElement ScrollView Foldout GroupBox Box TabView Tab RadioButtonGroup ToggleButtonGroup'.split(' '))

async function completeUxml(model: Model, position: monaco.Position): Promise<monaco.languages.CompletionList | null> {
  const path = pathOf(model.uri)
  const text = model.getValue()
  const offset = model.getOffsetAt(position)
  const writing = writingAt(text, offset)
  if (!writing) return null
  const typeOf = (tag: string): string => tag.slice(tag.indexOf(':') + 1)

  if (writing.kind === 'close') {
    const open: string[] = []
    for (const [, close, tag, rest] of text.slice(0, offset).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([\w:.-]+)((?:"[^"]*"|[^">])*)>/g)) {
      if (close) open.splice(Math.max(0, open.lastIndexOf(tag)))
      else if (!rest.endsWith('/')) open.push(tag)
    }
    const tag = open.at(-1)
    const closing = text[offset] === '>' ? '' : '>'
    return tag ? suggestions(position, writing.typed, [{ label: tag, kind: Kind.Struct, insertText: tag + closing }]) : null
  }

  if (writing.kind === 'tag') {
    const { unity, others } = prefixes(text)
    const own: Idea[] = [...(await customElements(others)).keys()].map((name) => ({
      label: name,
      kind: Kind.Class,
      detail: 'Componente do projeto',
      insertText: `${name}$0 />`,
      ...snippet
    }))
    const standard = Object.entries(ELEMENTS).map(([name, [detail, attributes]], i): Idea => {
      const first = name === 'Style' || name === 'Template' ? ' src="$0"' : name === 'Instance' ? ' template="$0"' : 'text' in attributes ? ' text="$0"' : '$0'
      // <Style> aceita vir sem prefixo, e é assim que o UI Builder escreve.
      const label = (name === 'Style' ? '' : unity) + name
      return {
        label,
        kind: Kind.Struct,
        detail,
        sortText: String(i).padStart(3, '0'),
        insertText: CONTAINERS.has(name) ? `${label}${first === '$0' ? '$1' : first.replace('$0', '$1')}>\n\t$0\n</${label}>` : `${label}${first} />`,
        ...snippet
      }
    })
    return suggestions(position, writing.typed, [...standard, ...own])
  }

  if (writing.kind === 'attribute') {
    const { others } = prefixes(text)
    const seen = (await customElements(others)).get(writing.tag)
    const names = [...new Set([...Object.keys(attributesOf(typeOf(writing.tag))), ...(seen ?? [])])].filter((n) => !writing.present.includes(n))
    return suggestions(
      position,
      writing.typed,
      names.map((name) => ({ label: name, kind: Kind.Property, insertText: `${name}="$0"`, sortText: /^(name|class|text|src)$/.test(name) ? `0${name}` : `1${name}`, ...snippet, ...again }))
    )
  }

  const { name, typed, tag } = writing
  if (name === 'class') {
    const { classes } = declared(await sheetsFor(path))
    const word = /\S*$/.exec(typed)![0]
    const present = typed.slice(0, typed.length - word.length).split(/\s+/)
    return suggestions(position, word, [...classes].filter(([c]) => !present.includes(c)).map(([label, detail]) => ({ label, detail, kind: Kind.Class })))
  }
  if (name === 'style') return completeDeclaration(path, typed.slice(typed.lastIndexOf(';') + 1), position)
  if (name === 'src') return suggestions(position, typed, await linkIdeas(path, typeOf(tag) === 'Template' ? /\.uxml$/i : /\.uss$/i))
  if (name === 'template') {
    const templates: string[] = []
    const visit = (node: UxmlNode): void => {
      if (node.type === 'Template') templates.push(attribute(node, 'name') ?? '')
      node.children.forEach(visit)
    }
    await loadText(path)
    const { root } = uxmlOf(path, text)
    if (root) visit(root)
    return suggestions(position, typed, templates.filter(Boolean).map((label) => ({ label, kind: Kind.Reference })))
  }
  return suggestions(position, typed, (attributesOf(typeOf(tag))[name] ?? []).map((label) => ({ label })))
}

/** Arquivos da mesma pasta pelo nome; os outros, a partir de /Assets. */
async function linkIdeas(from: string, pattern: RegExp): Promise<Idea[]> {
  const near = (await projectFiles()).filter((path) => pattern.test(path) && path !== from && dirname(path) === dirname(from))
  const far = (await fileIdeas(pattern)).filter(({ label }) => basename(label) !== basename(from))
  return [...near.map((path): Idea => ({ label: basename(path), kind: Kind.File, sortText: `0${basename(path)}` })), ...far.map((idea) => ({ ...idea, sortText: `1${idea.label}` }))]
}

// ---------------------------------------------------------------- cores

const channel = (value: string): number => Math.min(1, Math.max(0, value.endsWith('%') ? parseFloat(value) / 100 : Number(value) / 255))

function readColor(text: string): monaco.languages.IColor | null {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text)?.[1]
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const parts = hex.length < 6 ? [...hex].map((c) => c + c) : hex.match(/../g)!
    const [red, green, blue, alpha = 1] = parts.map((p) => parseInt(p, 16) / 255)
    return { red, green, blue, alpha }
  }
  const parts = /^rgba?\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*(?:,\s*([\d.]+%?)\s*)?\)$/i.exec(text)
  if (!parts) return null
  const [, r, g, b, a = '1'] = parts
  return { red: channel(r), green: channel(g), blue: channel(b), alpha: a.endsWith('%') ? parseFloat(a) / 100 : Number(a) }
}

const colors: monaco.languages.DocumentColorProvider = {
  provideDocumentColors: (model) =>
    [...model.getValue().matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].flatMap((found) => {
      const color = readColor(found[0])
      const before = model.getValue().slice(0, found.index)
      // Fora das chaves, # é o nome de um elemento e não uma cor.
      if (!color || before.lastIndexOf('{') <= before.lastIndexOf('}')) return []
      const start = model.getPositionAt(found.index)
      return [{ color, range: new monaco.Range(start.lineNumber, start.column, start.lineNumber, start.column + found[0].length) }]
    }),
  provideColorPresentations(_, { color: { red, green, blue, alpha } }) {
    const [r, g, b] = [red, green, blue].map((c) => Math.round(c * 255))
    const hex = (value: number): string => value.toString(16).padStart(2, '0').toUpperCase()
    const opacity = Math.round(alpha * 100) / 100
    const short = { label: `#${hex(r)}${hex(g)}${hex(b)}${alpha < 1 ? hex(Math.round(alpha * 255)) : ''}` }
    const long = { label: alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${opacity})` : `rgb(${r}, ${g}, ${b})` }
    return alpha < 1 ? [long, short] : [short, long]
  }
}

// ---------------------------------------------------------------- avisos

const OWNER = 'uitk'

function check(model: Model): void {
  if (model.isDisposed()) return
  const text = model.getValue()
  const marker = (start: number, end: number, message: string, severity: monaco.MarkerSeverity): monaco.editor.IMarkerData => {
    const from = model.getPositionAt(start)
    const to = model.getPositionAt(end)
    return { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column, message, severity, source: 'UI Toolkit' }
  }
  const markers: monaco.editor.IMarkerData[] = []
  if (model.getLanguageId() === 'uxml') {
    const { error } = uxmlOf(pathOf(model.uri), text)
    if (error) markers.push(marker(error.start, error.end, error.message, monaco.MarkerSeverity.Error))
  } else
    for (const rule of parseUss(text).rules)
      for (const { name, start } of rule.declarations)
        if (!name.startsWith('--') && !PROPERTIES.has(name)) {
          const instead = INSTEAD[name]
          markers.push(marker(start, start + name.length, `O Unity não conhece "${name}" e vai ignorar esta linha${instead ? `: ${instead}` : ''}.`, monaco.MarkerSeverity.Warning))
        }
  monaco.editor.setModelMarkers(model, OWNER, markers)
}

export function connectUiToolkit(): void {
  monaco.languages.registerCompletionItemProvider('uxml', { triggerCharacters: ['<', '/', ' ', '"', ':', '.', ';', '-'], provideCompletionItems: completeUxml })
  monaco.languages.registerCompletionItemProvider('uss', { triggerCharacters: ['.', ':', '-', ' ', '(', '"', '#'], provideCompletionItems: completeUss })
  monaco.languages.registerColorProvider('uss', colors)

  const follow = (model: Model): void => {
    let timer: ReturnType<typeof setTimeout>
    const later = (): void => {
      clearTimeout(timer)
      if (['uxml', 'uss'].includes(model.getLanguageId())) timer = setTimeout(() => check(model), 300)
      else monaco.editor.setModelMarkers(model, OWNER, [])
    }
    model.onDidChangeContent(later)
    model.onDidChangeLanguage(later)
    later()
  }
  monaco.editor.getModels().forEach(follow)
  monaco.editor.onDidCreateModel(follow)
}
