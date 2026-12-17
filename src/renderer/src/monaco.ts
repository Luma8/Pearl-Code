// As mensagens em português precisam carregar antes do editor.
import 'virtual:monaco-pt-br'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import { createHighlighterCore, type HighlighterCore, type LanguageRegistration } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import { INITIAL, type StateStack } from 'shiki/textmate'
import { get } from './store'
import { themeNames, type ThemeName } from '../../shared/themes'
import { codeTheme, editorColors } from './themes'
import { ELEMENTS } from './uitk/catalog'

export { monaco }

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === 'json') return new JsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
    return new EditorWorker()
  }
}

type Loader = () => Promise<{ default: LanguageRegistration[] }>

/** A gramática do CSS, acrescida dos elementos e das propriedades -unity-* do USS. */
const loadUss: Loader = async () => {
  const [css] = (await import('@shikijs/langs/css')).default
  const text = JSON.stringify(css)
    .replaceAll('webkit|apple|', 'unity|webkit|apple|')
    .replaceAll('ah|apple|', 'unity|ah|apple|')
    .replaceAll('|abbr|', `|abbr|${Object.keys(ELEMENTS).join('|')}|`)
  return { default: [{ ...(JSON.parse(text) as LanguageRegistration), name: 'uss', scopeName: 'source.uss' }] }
}

/** Id da linguagem no Monaco → gramática TextMate, carregada só quando um arquivo a usa. */
const grammars: Record<string, [name: string, load: Loader]> = {
  // TSX e JSX cobrem também TypeScript e JavaScript puros.
  typescript: ['tsx', () => import('@shikijs/langs/tsx')],
  javascript: ['jsx', () => import('@shikijs/langs/jsx')],
  json: ['jsonc', () => import('@shikijs/langs/jsonc')],
  html: ['html', () => import('@shikijs/langs/html')],
  css: ['css', () => import('@shikijs/langs/css')],
  scss: ['scss', () => import('@shikijs/langs/scss')],
  less: ['less', () => import('@shikijs/langs/less')],
  vue: ['vue', () => import('@shikijs/langs/vue')],
  svelte: ['svelte', () => import('@shikijs/langs/svelte')],
  astro: ['astro', () => import('@shikijs/langs/astro')],
  markdown: ['markdown', () => import('@shikijs/langs/markdown')],
  mdx: ['mdx', () => import('@shikijs/langs/mdx')],
  python: ['python', () => import('@shikijs/langs/python')],
  java: ['java', () => import('@shikijs/langs/java')],
  kotlin: ['kotlin', () => import('@shikijs/langs/kotlin')],
  csharp: ['csharp', () => import('@shikijs/langs/csharp')],
  fsharp: ['fsharp', () => import('@shikijs/langs/fsharp')],
  vb: ['vb', () => import('@shikijs/langs/vb')],
  c: ['c', () => import('@shikijs/langs/c')],
  cpp: ['cpp', () => import('@shikijs/langs/cpp')],
  rust: ['rust', () => import('@shikijs/langs/rust')],
  go: ['go', () => import('@shikijs/langs/go')],
  swift: ['swift', () => import('@shikijs/langs/swift')],
  dart: ['dart', () => import('@shikijs/langs/dart')],
  php: ['php', () => import('@shikijs/langs/php')],
  ruby: ['ruby', () => import('@shikijs/langs/ruby')],
  lua: ['lua', () => import('@shikijs/langs/lua')],
  luau: ['luau', () => import('@shikijs/langs/luau')],
  perl: ['perl', () => import('@shikijs/langs/perl')],
  r: ['r', () => import('@shikijs/langs/r')],
  scala: ['scala', () => import('@shikijs/langs/scala')],
  elixir: ['elixir', () => import('@shikijs/langs/elixir')],
  haskell: ['haskell', () => import('@shikijs/langs/haskell')],
  zig: ['zig', () => import('@shikijs/langs/zig')],
  sql: ['sql', () => import('@shikijs/langs/sql')],
  graphql: ['graphql', () => import('@shikijs/langs/graphql')],
  prisma: ['prisma', () => import('@shikijs/langs/prisma')],
  shell: ['shellscript', () => import('@shikijs/langs/shellscript')],
  powershell: ['powershell', () => import('@shikijs/langs/powershell')],
  bat: ['bat', () => import('@shikijs/langs/bat')],
  dockerfile: ['docker', () => import('@shikijs/langs/docker')],
  makefile: ['make', () => import('@shikijs/langs/make')],
  yaml: ['yaml', () => import('@shikijs/langs/yaml')],
  toml: ['toml', () => import('@shikijs/langs/toml')],
  ini: ['ini', () => import('@shikijs/langs/ini')],
  dotenv: ['dotenv', () => import('@shikijs/langs/dotenv')],
  xml: ['xml', () => import('@shikijs/langs/xml')],
  uxml: ['xml', () => import('@shikijs/langs/xml')],
  uss: ['uss', loadUss],
  shaderlab: ['shaderlab', () => import('@shikijs/langs/shaderlab')],
  hlsl: ['hlsl', () => import('@shikijs/langs/hlsl')],
  glsl: ['glsl', () => import('@shikijs/langs/glsl')],
  diff: ['diff', () => import('@shikijs/langs/diff')]
}

/** Linguagens que o Monaco não traz. */
const extraLanguages: (monaco.languages.ILanguageExtensionPoint & { comment?: string; block?: [string, string] })[] = [
  { id: 'vue', extensions: ['.vue'], aliases: ['Vue'], block: ['<!--', '-->'] },
  { id: 'svelte', extensions: ['.svelte'], aliases: ['Svelte'], block: ['<!--', '-->'] },
  { id: 'astro', extensions: ['.astro'], aliases: ['Astro'], block: ['<!--', '-->'] },
  { id: 'toml', extensions: ['.toml'], filenames: ['Cargo.lock', 'poetry.lock'], aliases: ['TOML'], comment: '#' },
  { id: 'dotenv', extensions: ['.env'], filenamePatterns: ['.env.*'], filenames: ['.env'], aliases: ['Env'], comment: '#' },
  { id: 'makefile', extensions: ['.mk'], filenames: ['Makefile', 'makefile', 'GNUmakefile'], aliases: ['Makefile'], comment: '#' },
  { id: 'prisma', extensions: ['.prisma'], aliases: ['Prisma'], comment: '//' },
  { id: 'haskell', extensions: ['.hs'], aliases: ['Haskell'], comment: '--' },
  { id: 'zig', extensions: ['.zig'], aliases: ['Zig'], comment: '//' },
  { id: 'luau', extensions: ['.luau'], aliases: ['Luau'], comment: '--', block: ['--[[', ']]'] },
  { id: 'uxml', extensions: ['.uxml'], aliases: ['UXML'], block: ['<!--', '-->'] },
  { id: 'uss', extensions: ['.uss', '.tss'], aliases: ['USS'], block: ['/*', '*/'] },
  { id: 'shaderlab', extensions: ['.shader'], aliases: ['ShaderLab'], comment: '//', block: ['/*', '*/'] },
  { id: 'hlsl', extensions: ['.hlsl', '.cginc', '.compute', '.fx', '.hlsli', '.raytrace'], aliases: ['HLSL'], comment: '//', block: ['/*', '*/'] },
  { id: 'glsl', extensions: ['.glsl', '.vert', '.frag'], aliases: ['GLSL'], comment: '//', block: ['/*', '*/'] },
  { id: 'diff', extensions: ['.diff', '.patch'], aliases: ['Diff'] }
]

const LANGUAGE_MASK = 0xff
const FOREGROUND_OFFSET = 15

class LineState implements monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone(): LineState {
    return this
  }
  equals(other: monaco.languages.IState): boolean {
    return other instanceof LineState && (other.stack === this.stack || this.stack.equals(other.stack))
  }
}

let highlighter: HighlighterCore
const loaded = new Map<string, string>()

function tokensProvider(languageId: string, grammarName: string): monaco.languages.EncodedTokensProvider {
  const grammar = highlighter.getLanguage(grammarName)
  const encodedId = monaco.languages.getEncodedLanguageId(languageId)
  return {
    getInitialState: () => new LineState(INITIAL),
    tokenizeEncoded(line, state) {
      const { stack } = state as LineState
      // Linhas gigantes (arquivos minificados) travariam a interface.
      if (line.length > 20_000)
        return { tokens: new Uint32Array([0, encodedId | (1 << FOREGROUND_OFFSET)]), endState: state }
      const result = grammar.tokenizeLine2(line, stack, 500)
      const { tokens } = result
      for (let i = 1; i < tokens.length; i += 2) tokens[i] = (tokens[i] & ~LANGUAGE_MASK) | encodedId
      return { tokens, endState: new LineState(result.ruleStack) }
    }
  }
}

export function applyTheme(name: ThemeName): void {
  monaco.languages.setColorMap(highlighter.setTheme(name).colorMap)
  monaco.editor.setTheme(name)
  // Os índices de cor mudam com o tema, então o código aberto é colorido de novo.
  for (const [languageId, grammar] of loaded)
    monaco.languages.setTokensProvider(languageId, tokensProvider(languageId, grammar))
}

export async function setupMonaco(theme: ThemeName): Promise<void> {
  highlighter = await createHighlighterCore({
    themes: themeNames.map(codeTheme),
    langs: [],
    engine: createOnigurumaEngine(import('shiki/wasm'))
  })
  for (const name of themeNames)
    monaco.editor.defineTheme(name, { ...editorColors(name), inherit: true, rules: [] })

  for (const { comment, block, ...language } of extraLanguages) {
    monaco.languages.register(language)
    monaco.languages.setLanguageConfiguration(language.id, {
      comments: { lineComment: comment, blockComment: block },
      brackets: [
        ['{', '}'],
        ['[', ']'],
        ['(', ')']
      ],
      autoClosingPairs: ['{}', '[]', '()', '""', "''"].map(([open, close]) => ({ open, close }))
    })
  }
  // Recuo automático depois de "then", "do" e "function", e de volta no "end".
  const indentationRules = {
    increaseIndentPattern: /^((?!--).)*(\b(else|function|then|do|repeat)\b((?!\b(end|until)\b).)*|\{\s*)$/,
    decreaseIndentPattern: /^\s*((\b(elseif|else|end|until)\b)|\}|\))/
  }
  for (const id of ['lua', 'luau']) monaco.languages.setLanguageConfiguration(id, { indentationRules })
  monaco.languages.register({ id: 'json', filenames: ['.prettierrc', '.eslintrc', '.babelrc'], extensions: ['.asmdef', '.asmref', '.inputactions', '.shadergraph'] })
  // Nomes com hífen, como .barra--cheia e -unity-font, contam como uma palavra só.
  monaco.languages.setLanguageConfiguration('uss', { wordPattern: /[.#]?-{0,2}[\p{L}_][\p{L}\p{N}_-]*|#[0-9a-f]+/iu })
  monaco.languages.setLanguageConfiguration('uxml', {
    wordPattern: /[\p{L}_][\p{L}\p{N}_.-]*/u,
    onEnterRules: [
      {
        beforeText: /<([\w:.-]+)(?:"[^"]*"|[^"/>])*>$/,
        afterText: /^<\/[\w:.-]+>/,
        action: { indentAction: monaco.languages.IndentAction.IndentOutdent }
      },
      { beforeText: /<([\w:.-]+)(?:"[^"]*"|[^"/>])*>$/, action: { indentAction: monaco.languages.IndentAction.Indent } }
    ]
  })

  for (const [languageId, [grammar, load]] of Object.entries(grammars))
    monaco.languages.registerTokensProviderFactory(languageId, {
      async create() {
        await highlighter.loadLanguage(load)
        loaded.set(languageId, grammar)
        return tokensProvider(languageId, grammar)
      }
    })

  const { jsonDefaults } = monaco.json
  jsonDefaults.setModeConfiguration({ ...jsonDefaults.modeConfiguration, tokens: false })
  jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: true, trailingCommas: 'ignore' })

  // TypeScript e JavaScript ficam por conta do servidor de linguagem (lsp.ts), que vê o projeto todo.
  for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
    defaults.setModeConfiguration({})
    defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true, noSuggestionDiagnostics: true })
  }
  applyTheme(theme)
}

export function languageOf(path: string): string {
  const name = path.split(/[\\/]/).at(-1)!.toLowerCase()
  if (name.startsWith('.env')) return 'dotenv'
  // Projetos de Roblox antigos usam .lua, mas o conteúdo é Luau.
  if (name.endsWith('.lua') && get().rojo.project) return 'luau'
  let best = { id: 'plaintext', length: 0 }
  for (const language of monaco.languages.getLanguages()) {
    if (language.filenames?.some((f) => f.toLowerCase() === name)) return language.id
    for (const ext of language.extensions ?? [])
      if (name.endsWith(ext.toLowerCase()) && ext.length > best.length) best = { id: language.id, length: ext.length }
  }
  return best.id
}

export function languageName(id: string): string {
  if (id === 'plaintext') return 'Texto simples'
  return monaco.languages.getLanguages().find((l) => l.id === id && l.aliases?.length)?.aliases?.[0] ?? id
}
