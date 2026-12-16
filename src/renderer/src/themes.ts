import type { ThemeRegistration } from 'shiki/core'
import type { Settings } from '../../shared/types'

export type ThemeName = Settings['workbench.theme']

interface Palette {
  light: boolean
  bg: string
  raised: string
  border: string
  text: string
  muted: string
  faint: string
  accent: string
  /** Decoradores, atributos e títulos. */
  ochre: string
  comment: string
  keyword: string
  string: string
  number: string
  type: string
  fn: string
  tag: string
  property: string
  operator: string
  red: string
  green: string
  yellow: string
}

// As cores da interface ficam em styles.css; aqui estão só as do código e do terminal.
const palettes: Record<ThemeName, Palette> = {
  'pearl-dark': {
    light: false,
    bg: '#171a21',
    raised: '#20242d',
    border: '#2c323e',
    text: '#d8dde8',
    muted: '#8d95a8',
    faint: '#4a5369',
    accent: '#45d0ff',
    ochre: '#e9c37a',
    comment: '#6f7a92',
    keyword: '#b9a5ff',
    string: '#9ddb9b',
    number: '#ffb07c',
    type: '#6fd6d2',
    fn: '#82b8ff',
    tag: '#ff8f9c',
    property: '#b5c7e8',
    operator: '#9aa5bd',
    red: '#ff7a85',
    green: '#7fd18b',
    yellow: '#f0c766'
  },
  'pearl-light': {
    light: true,
    bg: '#ffffff',
    raised: '#ffffff',
    border: '#d9dde7',
    text: '#252b3a',
    muted: '#626c82',
    faint: '#a9b1c2',
    accent: '#00779a',
    ochre: '#946200',
    comment: '#737d92',
    keyword: '#6b45d1',
    string: '#227a3b',
    number: '#b4500b',
    type: '#0c7a78',
    fn: '#1a5fc4',
    tag: '#c22f48',
    property: '#37517e',
    operator: '#566078',
    red: '#c9303f',
    green: '#23803c',
    yellow: '#9a6700'
  }
}

export function codeTheme(name: ThemeName): ThemeRegistration {
  const p = palettes[name]
  const rule = (color: string, scope: string[], fontStyle?: string) => ({
    scope,
    settings: { foreground: color, ...(fontStyle ? { fontStyle } : {}) }
  })
  return {
    name,
    type: p.light ? 'light' : 'dark',
    colors: { 'editor.background': p.bg, 'editor.foreground': p.text },
    settings: [
      { settings: { foreground: p.text, background: p.bg } },
      rule(p.comment, ['comment', 'punctuation.definition.comment', 'string.comment'], 'italic'),
      rule(p.keyword, ['keyword', 'storage', 'storage.type', 'keyword.operator.new', 'keyword.operator.expression', 'variable.language']),
      rule(p.operator, ['keyword.operator', 'punctuation', 'meta.brace', 'storage.type.function.arrow']),
      rule(p.string, ['string', 'punctuation.definition.string', 'markup.inline.raw', 'markup.fenced_code.block']),
      rule(p.number, ['constant.numeric', 'constant.language', 'constant.character', 'constant.other', 'keyword.other.unit', 'string.regexp']),
      rule(p.type, ['entity.name.type', 'entity.name.class', 'entity.other.inherited-class', 'support.type', 'support.class', 'entity.name.namespace', 'storage.type.cs', 'storage.type.java']),
      rule(p.fn, ['entity.name.function', 'support.function', 'meta.function-call.generic', 'variable.function']),
      rule(p.tag, ['entity.name.tag', 'punctuation.definition.tag', 'variable.parameter.function.language.special', 'keyword.other.important']),
      rule(p.property, ['variable.other.property', 'support.type.property-name', 'meta.object-literal.key', 'entity.name.tag.yaml', 'variable.other.object.property', 'support.type.property-name.json']),
      rule(p.ochre, ['entity.other.attribute-name', 'entity.name.function.decorator', 'meta.decorator', 'punctuation.definition.template-expression']),
      rule(p.text, ['meta.template.expression', 'variable', 'variable.parameter', 'support.variable']),
      rule(p.ochre, ['markup.heading', 'entity.name.section', 'punctuation.definition.heading'], 'bold'),
      rule(p.text, ['markup.bold'], 'bold'),
      rule(p.text, ['markup.italic'], 'italic'),
      rule(p.fn, ['markup.underline.link', 'string.other.link']),
      rule(p.green, ['markup.inserted']),
      rule(p.red, ['markup.deleted', 'invalid'])
    ]
  }
}

export function editorColors(name: ThemeName): { base: 'vs' | 'vs-dark'; colors: Record<string, string> } {
  const p = palettes[name]
  return {
    base: p.light ? 'vs' : 'vs-dark',
    colors: {
      'editor.background': p.bg,
      'editor.foreground': p.text,
      'editorLineNumber.foreground': p.faint,
      'editorLineNumber.activeForeground': p.accent,
      'editorCursor.foreground': p.accent,
      'editor.lineHighlightBackground': p.light ? '#f4f6fa' : '#1d212a',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': p.light ? '#cfdcf7' : '#33415f',
      'editor.inactiveSelectionBackground': p.light ? '#e4eaf6' : '#262f44',
      'editor.wordHighlightBackground': p.light ? '#45d0ff40' : '#45d0ff1f',
      'editor.wordHighlightStrongBackground': p.light ? '#45d0ff66' : '#45d0ff33',
      'editor.findMatchBackground': p.light ? '#8fe0ff' : '#45d0ff66',
      'editor.findMatchForeground': p.light ? '#0b2530' : '#ffffff',
      'minimap.findMatchHighlight': '#45d0ffb0',
      'editorOverviewRuler.findMatchForeground': '#45d0ffb0',
      'editor.findMatchHighlightBackground': p.light ? '#d3f2ff' : '#45d0ff2e',
      'editorIndentGuide.background1': p.light ? '#e8ebf2' : '#222735',
      'editorIndentGuide.activeBackground1': p.light ? '#b9c1d2' : '#465069',
      'editorBracketMatch.background': p.light ? '#45d0ff40' : '#45d0ff26',
      'editorBracketMatch.border': p.light ? '#19a5d1' : '#45d0ff80',
      'editorBracketHighlight.foreground1': p.operator,
      'editorBracketHighlight.foreground2': p.keyword,
      'editorBracketHighlight.foreground3': p.type,
      'editorGutter.background': p.bg,
      'editorWidget.background': p.raised,
      'editorWidget.border': p.border,
      'editorWidget.foreground': p.text,
      'editorSuggestWidget.selectedBackground': p.light ? '#e2e8f5' : '#2d3442',
      'editorSuggestWidget.background': p.raised,
      'editorSuggestWidget.border': p.border,
      'editorSuggestWidget.foreground': p.text,
      'editorSuggestWidget.selectedForeground': p.text,
      'editorSuggestWidget.highlightForeground': p.accent,
      'editorSuggestWidget.focusHighlightForeground': p.accent,
      'symbolIcon.functionForeground': p.fn,
      'symbolIcon.methodForeground': p.fn,
      'symbolIcon.constructorForeground': p.fn,
      'symbolIcon.classForeground': p.type,
      'symbolIcon.interfaceForeground': p.type,
      'symbolIcon.structForeground': p.type,
      'symbolIcon.typeParameterForeground': p.type,
      'symbolIcon.moduleForeground': p.keyword,
      'symbolIcon.keywordForeground': p.keyword,
      'symbolIcon.enumeratorForeground': p.number,
      'symbolIcon.enumeratorMemberForeground': p.number,
      'symbolIcon.constantForeground': p.number,
      'symbolIcon.variableForeground': p.property,
      'symbolIcon.fieldForeground': p.property,
      'symbolIcon.propertyForeground': p.property,
      'symbolIcon.snippetForeground': p.accent,
      'editorHoverWidget.background': p.raised,
      'editorHoverWidget.border': p.border,
      'editorStickyScroll.background': p.bg,
      'editorStickyScrollHover.background': p.raised,
      'editorError.foreground': p.red,
      'editorWarning.foreground': p.yellow,
      'editorOverviewRuler.border': '#00000000',
      'minimap.background': p.bg,
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': p.light ? '#8c96ac40' : '#6b769040',
      'scrollbarSlider.hoverBackground': p.light ? '#8c96ac70' : '#6b769070',
      'scrollbarSlider.activeBackground': p.light ? '#8c96ac99' : '#6b769099',
      'diffEditor.insertedTextBackground': p.light ? '#2aa84a33' : '#4fc06a33',
      'diffEditor.removedTextBackground': p.light ? '#e0405033' : '#ff6b7833',
      'diffEditor.insertedLineBackground': p.light ? '#2aa84a17' : '#4fc06a17',
      'diffEditor.removedLineBackground': p.light ? '#e0405014' : '#ff6b7817',
      'input.background': p.light ? '#f4f6fa' : '#101319',
      'input.border': p.border,
      'input.foreground': p.text,
      'inputOption.activeBorder': p.accent,
      'inputOption.activeForeground': p.text,
      'inputOption.activeBackground': p.light ? '#45d0ff55' : '#45d0ff33',
      'menu.background': p.raised,
      'menu.foreground': p.text,
      'menu.selectionBackground': p.light ? '#e2e8f5' : '#2d3442',
      'menu.selectionForeground': p.text,
      'menu.separatorBackground': p.border,
      'quickInput.background': p.raised,
      'quickInputList.focusBackground': p.light ? '#e2e8f5' : '#2d3442',
      'quickInputList.focusForeground': p.text,
      'list.hoverBackground': p.light ? '#edf0f6' : '#232938',
      'list.highlightForeground': p.accent,
      'widget.shadow': p.light ? '#25304a26' : '#00000066',
      'peekViewEditor.background': p.raised,
      'peekViewResult.background': p.raised,
      'peekViewTitle.background': p.raised,
      'peekView.border': p.accent,
      focusBorder: p.accent
    }
  }
}

export function terminalTheme(name: ThemeName): Record<string, string> {
  const p = palettes[name]
  return {
    background: p.bg,
    foreground: p.text,
    cursor: p.accent,
    cursorAccent: p.bg,
    selectionBackground: p.light ? '#cfdcf7' : '#33415f',
    black: p.light ? '#252b3a' : '#2a3040',
    red: p.red,
    green: p.green,
    yellow: p.yellow,
    blue: p.fn,
    magenta: p.keyword,
    cyan: p.type,
    white: p.light ? '#626c82' : '#d3d9e8',
    brightBlack: p.comment,
    brightRed: p.red,
    brightGreen: p.green,
    brightYellow: p.yellow,
    brightBlue: p.fn,
    brightMagenta: p.keyword,
    brightCyan: p.type,
    brightWhite: p.light ? '#252b3a' : '#ffffff'
  }
}
