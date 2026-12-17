/**
 * Monta a tela descrita por um UXML: a árvore de elementos e o estilo final de cada um segundo o USS.
 * Não depende do navegador nem do Monaco.
 */
import type { UnityPanel } from '../../../shared/types'
import { add, createElement, dress, type Applied, type LoadedSheet, type UiElement } from './controls.ts'
import { DEFAULT_THEME } from './theme.ts'
import { matches, parseDeclarations, parseUss, type Selector, type Sheet } from './uss.ts'
import { attribute, parseUxml, type Uxml, type UxmlNode } from './uxml.ts'

export interface Screen {
  root: UiElement
  warnings: string[]
}

export interface Sources {
  /** Texto já lido. null quando o arquivo não existe. */
  text: (path: string) => string | null
  /** Caminho absoluto de um endereço escrito em `from`. null se não der para saber. */
  resolve: (url: string, from: string) => string | null
}

/** Guarda o último resultado de cada arquivo: ao digitar, só um deles muda por vez. */
function remember<T>(parse: (text: string) => T): (path: string, text: string) => T {
  const known = new Map<string, { text: string; result: T }>()
  return (path, text) => {
    const last = known.get(path)
    if (last?.text === text) return last.result
    const result = parse(text)
    known.set(path, { text, result })
    return result
  }
}
export const sheetOf: (path: string, text: string) => Sheet = remember(parseUss)
export const uxmlOf: (path: string, text: string) => Uxml = remember(parseUxml)

const UNITY_SPACE = /^UnityE(ngine|ditor)\b/
const isLink = (node: UxmlNode): boolean => node.type === 'Style' || node.type === 'Template'
const addressOf = (node: UxmlNode): string | undefined => attribute(node, 'src') ?? attribute(node, 'path')
export const isSheet = (path: string): boolean => /\.(uss|tss)$/i.test(path)

/** Endereços que um UXML ou USS usa diretamente. */
export function references(path: string, text: string): string[] {
  if (isSheet(path)) return sheetOf(path, text).imports.filter((url) => !url.startsWith('unity-theme:'))
  const found: string[] = []
  const visit = (node: UxmlNode): void => {
    const url = isLink(node) && addressOf(node)
    if (url) found.push(url)
    node.children.forEach(visit)
  }
  const { root } = uxmlOf(path, text)
  if (root) visit(root)
  return found
}

/** Estados que a pessoa pode simular. */
export const STATES = ['hover', 'active', 'focus', 'checked', 'disabled'] as const
export type StateName = (typeof STATES)[number]

const defaults: LoadedSheet = { path: null, sheet: parseUss(DEFAULT_THEME) }

interface BuildOptions {
  sources: Sources
  /** Folha de estilo do painel (.tss), se houver. */
  theme?: string | null
  /** Estados simulados, pelo endereço do elemento na árvore (ver `trailOf`). */
  forced?: Map<string, Set<StateName>>
}

const fileName = (url: string): string => url.replace(/[?#].*/, '').split(/[\\/]/).at(-1)!

/** A folha e as que ela importa, na ordem em que valem. */
export function loadSheets(path: string, sources: Sources, warn: (text: string) => void = () => {}, seen = new Set<string>()): LoadedSheet[] {
  if (seen.has(path)) return []
  seen.add(path)
  const text = sources.text(path)
  if (text === null) {
    warn(`Não encontrei ${fileName(path)}.`)
    return []
  }
  const imported = references(path, text).flatMap((url) => {
    const target = sources.resolve(url, path)
    return target ? loadSheets(target, sources, warn, seen) : []
  })
  return [...imported, { path, sheet: sheetOf(path, text) }]
}

export function buildScreen(path: string, { sources, theme, forced }: BuildOptions): Screen {
  const warnings = new Set<string>()
  const warn = (text: string): void => void warnings.add(text)

  const build = (file: string, container: UiElement, trail: string[], overrides: Map<string, UxmlNode[]>): void => {
    const text = sources.text(file)
    if (text === null) return warn(`Não encontrei ${fileName(file)}.`)
    const templates = new Map<string, string | null>()

    const visit = (node: UxmlNode, parent: UiElement): void => {
      if (node.type === 'AttributeOverrides') return
      if (isLink(node)) {
        const url = addressOf(node)
        const target = url ? sources.resolve(url, file) : null
        if (url && !target) warn(`Não encontrei ${fileName(url)}.`)
        if (node.type === 'Template') templates.set(attribute(node, 'name') ?? '', target)
        else if (target) parent.sheets.push(...loadSheets(target, sources, warn))
        return
      }
      const name = attribute(node, 'name') ?? ''
      const changed = (name && overrides.get(name)?.flatMap((o) => o.attributes)) || []
      const get = (key: string): string | undefined => changed.findLast((a) => a.name === key)?.value ?? attribute(node, key)

      const instance = node.type === 'Instance'
      const el = createElement(instance ? 'TemplateContainer' : node.type, get('class'), {
        name,
        source: { path: file, node },
        custom: !instance && node.space !== '' && !UNITY_SPACE.test(node.space)
      })
      const style = node.attributes.find((a) => a.name === 'style')
      if (style) el.inline = parseDeclarations(style.value, style.valueStart)
      if (get('enabled') === 'false') el.states.add('disabled')
      add(parent, el)
      if (instance) {
        const key = attribute(node, 'template') ?? ''
        const target = templates.get(key)
        if (!templates.has(key)) warn(`O modelo "${key}" não foi declarado com <Template>.`)
        else if (target && trail.includes(target)) warn(`${fileName(target)} inclui a si mesmo.`)
        else if (target) {
          const inner = new Map<string, UxmlNode[]>()
          for (const child of node.children) {
            const id = child.type === 'AttributeOverrides' && attribute(child, 'element-name')
            if (id) inner.set(id, [...(inner.get(id) ?? []), child])
          }
          build(target, el, [...trail, target], inner)
        }
      }
      const content = el.custom ? el : dress(el, get)
      for (const child of node.children) visit(child, content)
    }
    for (const child of uxmlOf(file, text).root?.children ?? []) visit(child, container)
  }

  const root = createElement('TemplateContainer', 'unity-ui-document__root', { inline: parseDeclarations('flex-grow: 1') })
  root.states.add('root')
  if (theme) root.sheets.push(...loadSheets(theme, sources, warn))
  build(path, root, [path], new Map())

  const setStates = (el: UiElement, trail: string, sheets: LoadedSheet[]): void => {
    for (const state of forced?.get(trail) ?? []) {
      el.states.add(state)
      // O mouse sobre um elemento também está sobre os que o contêm.
      if (state === 'hover' || state === 'active') for (let up = el.parent; up; up = up.parent) up.states.add(state)
    }
    if (el.parent?.states.has('disabled')) el.states.add('disabled')
    if (el.states.has('disabled')) el.classes.add('unity-disabled')
    else el.states.add('enabled')
    el.sheets = [...sheets, ...el.sheets]
    el.children.forEach((child, i) => setStates(child, `${trail}/${i}`, el.sheets))
  }
  setStates(root, '', [])
  for (const el of walk(root)) cascade(el)
  return { root, warnings: [...warnings] }
}

/** Endereço de um elemento na árvore, estável enquanto a estrutura não muda. */
export const trailOf = (el: UiElement): string => (el.parent ? `${trailOf(el.parent)}/${el.parent.children.indexOf(el)}` : '')

/** O elemento e tudo dentro dele, de fora para dentro. */
export function* walk(el: UiElement): Generator<UiElement> {
  yield el
  for (const child of el.children) yield* walk(child)
}

/** Elemento mais próximo que está escrito em um arquivo. */
export function written(el: UiElement | null): UiElement | null {
  let at = el
  while (at && !at.source) at = at.parent
  return at
}

// ---------------------------------------------------------------- cascata

const INHERITED = new Set(
  'color font-size letter-spacing word-spacing white-space visibility text-shadow -unity-font -unity-font-definition -unity-font-style -unity-text-align -unity-text-outline-width -unity-text-outline-color -unity-paragraph-spacing'.split(' ')
)
const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const words = (value: string): string[] => value.match(/(?:[^\s(]+\([^)]*\)|[^\s])+/g) ?? []

/** Desfaz atalhos como `margin: 4px 8px` em uma propriedade por lado. */
export function expand(name: string, value: string): [string, string][] {
  const four = (names: string[]): [string, string][] => {
    const [a, b = a, c = a, d = b] = words(value)
    return names.map((n, i) => [n, [a, b, c, d][i]])
  }
  switch (name) {
    case 'margin':
    case 'padding':
      return four(SIDES.map((s) => `${name}-${s}`))
    case 'border-width':
    case 'border-color':
      return four(SIDES.map((s) => `border-${s}-${name.slice(7)}`))
    case 'border-radius':
      return four(CORNERS.map((c) => `border-${c}-radius`))
    case 'flex': {
      const [grow, second, third] = words(value)
      const flex = (g: string, s: string, b: string): [string, string][] => [['flex-grow', g], ['flex-shrink', s], ['flex-basis', b]]
      if (grow === 'none') return flex('0', '0', 'auto')
      if (grow === 'auto') return flex('1', '1', 'auto')
      if (grow === 'initial') return flex('0', '1', 'auto')
      const shrink = second && /^[\d.]+$/.test(second)
      return flex(grow, shrink ? second : '1', third ?? (second && !shrink ? second : '0%'))
    }
    case '-unity-text-outline': {
      const parts = words(value)
      const width = parts.find((p) => /^[\d.]/.test(p)) ?? '0'
      return [['-unity-text-outline-width', width], ['-unity-text-outline-color', parts.find((p) => p !== width) ?? 'black']]
    }
    default:
      return [[name, value]]
  }
}

/** Troca var(--x) pelo valor. null quando a variável não existe e não há valor reserva. */
function substitute(value: string, vars: UiElement['vars'], depth = 0): string | null {
  if (!value.includes('var(')) return value
  if (depth > 20) return null
  let failed = false
  const next = value.replace(/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g, (_, name: string, fallback?: string) => {
    const found = vars.get(name)?.value ?? fallback?.trim()
    failed ||= found === undefined
    return found ?? ''
  })
  return failed || next === value ? null : substitute(next, vars, depth + 1)
}

/** Regras que valem para o elemento, da mais fraca para a mais forte. */
export function rulesFor(el: UiElement, anyState = false): Applied[] {
  const found: { applied: Applied; layer: number; weight: number }[] = []
  const collect = (sheet: LoadedSheet, layer: number): void => {
    for (const rule of sheet.sheet.rules) {
      let best: Selector | null = null
      for (const selector of rule.selectors)
        if ((!best || selector.weight > best.weight) && matches(selector, el, anyState)) best = selector
      if (best) found.push({ applied: { sheet, rule, selector: best.text, declarations: rule.declarations }, layer, weight: best.weight })
    }
  }
  collect(defaults, 0)
  for (const sheet of el.sheets) collect(sheet, 1)
  // Empates ficam na ordem em que as folhas e as regras aparecem.
  return found.sort((a, b) => a.layer - b.layer || a.weight - b.weight).map((f) => f.applied)
}

/** Calcula o estilo final. O pai precisa já ter passado por aqui. */
function cascade(el: UiElement): void {
  el.applied = rulesFor(el)
  if (el.inline.length) el.applied.push({ sheet: null, rule: null, selector: 'style', declarations: el.inline })
  if (el.parent) {
    el.vars = new Map(el.parent.vars)
    for (const [name, entry] of el.parent.style) if (INHERITED.has(name)) el.style.set(name, entry)
  }
  for (const from of el.applied)
    for (const declaration of from.declarations)
      if (declaration.name.startsWith('--')) el.vars.set(declaration.name, { value: declaration.value, declaration, from, owner: el })
  for (const from of el.applied)
    for (const declaration of from.declarations) {
      if (declaration.name.startsWith('--')) continue
      const value = substitute(declaration.value, el.vars)
      if (value === null) continue
      for (const [name, part] of expand(declaration.name, value.trim())) {
        if (part === 'initial') el.style.delete(name)
        else el.style.set(name, { value: part, declaration, from, owner: el })
      }
    }
  // O tamanho da letra em % é relativo ao do pai, e precisa chegar já calculado aos filhos.
  const size = el.style.get('font-size')
  if (size?.value.endsWith('%') && size.owner === el) {
    const base = parseFloat(el.parent?.style.get('font-size')?.value ?? '14')
    el.style.set('font-size', { ...size, value: `${(base * parseFloat(size.value)) / 100}px` })
  }
}

// ---------------------------------------------------------------- escala

/** Tamanho do painel, nas unidades do USS, em uma tela destes pixels. */
export function panelSize([width, height]: [number, number], panel: Pick<UnityPanel, 'mode' | 'scale' | 'reference' | 'fit' | 'match'> | null): [number, number] {
  if (!panel) return [width, height]
  let factor = panel.scale || 1
  const [w, h] = panel.reference
  if (panel.mode === 2 && w > 0 && h > 0) {
    const x = width / w
    const y = height / h
    factor = panel.fit === 1 ? Math.max(x, y) : panel.fit === 2 ? Math.min(x, y) : x + (y - x) * Math.min(1, Math.max(0, panel.match))
  }
  return [width / factor, height / factor]
}
