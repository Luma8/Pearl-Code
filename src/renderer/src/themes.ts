import type { ThemeRegistration } from 'shiki/core'
import { contrast, mix, themeOf, type ThemeName } from '../../shared/themes'

/** Cores da interface, usadas por styles.css. */
export function paintInterface(name: ThemeName): void {
  const t = themeOf(name)
  const { dataset, style } = document.documentElement
  const ink = contrast(t.glow, '#0b1016') > contrast(t.glow, '#ffffff') ? mix(t.glow, '#000000', 0.86) : '#ffffff'
  const variables: Record<string, string> = {
    'color-scheme': t.light ? 'light' : 'dark',
    '--frame': t.frame,
    '--bg': t.bg,
    '--raised': t.raised,
    '--field': t.field,
    '--hover': t.hover,
    '--active': t.active,
    '--border': t.border,
    '--edge': t.light ? `${t.text}14` : '#ffffff0a',
    '--text': t.text,
    '--muted': t.muted,
    '--glow': t.glow,
    '--ink': ink,
    '--accent': t.accent,
    '--mark': `${t.glow}${t.light ? '66' : '3d'}`,
    '--shadow': t.light ? `0 18px 48px ${t.text}33, 0 3px 10px ${t.text}1f` : '0 18px 48px #000a, 0 3px 10px #0006',
    '--c-blue': t.fn,
    '--c-cyan': t.type,
    '--c-yellow': t.yellow,
    '--c-orange': t.number,
    '--c-red': t.tag,
    '--c-violet': t.keyword,
    '--c-green': t.green,
    '--c-muted': t.muted
  }
  for (const [key, value] of Object.entries(variables)) style.setProperty(key, value)
  if (t.window) style.setProperty('--window', t.window)
  else style.removeProperty('--window')
  dataset.theme = name
  dataset.tone = t.light ? 'light' : 'dark'
}

export function codeTheme(name: ThemeName): ThemeRegistration {
  const p = themeOf(name)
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
  const p = themeOf(name)
  const glow = (alpha: string): string => p.glow + alpha
  return {
    base: p.light ? 'vs' : 'vs-dark',
    colors: {
      'editor.background': p.bg,
      'editor.foreground': p.text,
      'editorLineNumber.foreground': p.faint,
      'editorLineNumber.activeForeground': p.accent,
      'editorCursor.foreground': p.accent,
      'editor.lineHighlightBackground': p.line,
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': p.selection,
      'editor.inactiveSelectionBackground': p.selectionSoft,
      'editor.wordHighlightBackground': glow(p.light ? '33' : '1f'),
      'editor.wordHighlightStrongBackground': glow(p.light ? '55' : '33'),
      'editor.findMatchBackground': mix(p.bg, p.glow, p.light ? 0.6 : 0.45),
      'editor.findMatchForeground': p.light ? '#000000' : '#ffffff',
      'minimap.findMatchHighlight': glow('b0'),
      'editorOverviewRuler.findMatchForeground': glow('b0'),
      'editor.findMatchHighlightBackground': glow(p.light ? '3d' : '2e'),
      'editorIndentGuide.background1': p.indent,
      'editorIndentGuide.activeBackground1': p.indentActive,
      'editorBracketMatch.background': glow(p.light ? '33' : '26'),
      'editorBracketMatch.border': glow(p.light ? 'cc' : '80'),
      'editorBracketHighlight.foreground1': p.operator,
      'editorBracketHighlight.foreground2': p.keyword,
      'editorBracketHighlight.foreground3': p.type,
      'editorGutter.background': p.bg,
      'editorWidget.background': p.raised,
      'editorWidget.border': p.border,
      'editorWidget.foreground': p.text,
      'editorSuggestWidget.selectedBackground': p.active,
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
      'scrollbarSlider.background': `${p.muted}40`,
      'scrollbarSlider.hoverBackground': `${p.muted}70`,
      'scrollbarSlider.activeBackground': `${p.muted}99`,
      'diffEditor.insertedTextBackground': p.light ? '#2aa84a33' : '#4fc06a33',
      'diffEditor.removedTextBackground': p.light ? '#e0405033' : '#ff6b7833',
      'diffEditor.insertedLineBackground': p.light ? '#2aa84a17' : '#4fc06a17',
      'diffEditor.removedLineBackground': p.light ? '#e0405014' : '#ff6b7817',
      'input.background': p.field,
      'input.border': p.border,
      'input.foreground': p.text,
      'inputOption.activeBorder': p.accent,
      'inputOption.activeForeground': p.text,
      'inputOption.activeBackground': glow(p.light ? '55' : '33'),
      'menu.background': p.raised,
      'menu.foreground': p.text,
      'menu.selectionBackground': p.active,
      'menu.selectionForeground': p.text,
      'menu.separatorBackground': p.border,
      'quickInput.background': p.raised,
      'quickInputList.focusBackground': p.active,
      'quickInputList.focusForeground': p.text,
      'list.hoverBackground': p.hover,
      'list.highlightForeground': p.accent,
      'widget.shadow': p.light ? `${p.text}26` : '#00000066',
      'peekViewEditor.background': p.raised,
      'peekViewResult.background': p.raised,
      'peekViewTitle.background': p.raised,
      'peekView.border': p.accent,
      focusBorder: p.accent
    }
  }
}

export function terminalTheme(name: ThemeName): Record<string, string> {
  const p = themeOf(name)
  return {
    background: p.bg,
    foreground: p.text,
    cursor: p.accent,
    cursorAccent: p.bg,
    selectionBackground: p.selection,
    black: p.light ? p.text : p.active,
    red: p.red,
    green: p.green,
    yellow: p.yellow,
    blue: p.fn,
    magenta: p.keyword,
    cyan: p.type,
    white: p.light ? p.muted : p.text,
    brightBlack: p.comment,
    brightRed: p.red,
    brightGreen: p.green,
    brightYellow: p.yellow,
    brightBlue: p.fn,
    brightMagenta: p.keyword,
    brightCyan: p.type,
    brightWhite: p.light ? p.text : '#ffffff'
  }
}
