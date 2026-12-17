/** Leitor de USS: regras, seletores e declarações, com o lugar de cada um no texto. */

export interface Declaration {
  name: string
  value: string
  start: number
  end: number
}

/** Uma parte do seletor, como `Label.titulo:hover`. */
interface Compound {
  type: string | null
  id: string | null
  classes: string[]
  pseudos: string[]
  /** Liga à parte anterior: filho direto ou qualquer descendente. */
  child: boolean
}

export interface Selector {
  text: string
  parts: Compound[]
  weight: number
}

export interface Rule {
  selectors: Selector[]
  declarations: Declaration[]
  start: number
  end: number
}

export interface Sheet {
  rules: Rule[]
  imports: string[]
}

/** Troca comentários por espaços, para as posições continuarem valendo. */
const blank = (text: string): string => text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (c) => c.replace(/[^\n]/g, ' '))

function parseSelector(text: string): Selector | null {
  const parts: Compound[] = []
  let weight = 0
  let child = false
  for (const piece of text.replace(/\s*>\s*/g, ' > ').trim().split(/\s+/)) {
    if (piece === '>') {
      child = true
      continue
    }
    if (!/^(?:\*|[\w-]+)?(?:[.#:][\w-]+)*$/.test(piece) || !piece) return null
    const part: Compound = { type: null, id: null, classes: [], pseudos: [], child }
    child = false
    for (const [token] of piece.matchAll(/[.#:]?[\w-]+/g)) {
      const name = token.slice(1)
      if (token[0] === '#') (part.id = name), (weight += 100)
      else if (token[0] === '.') part.classes.push(name), (weight += 10)
      else if (token[0] === ':') part.pseudos.push(name), (weight += 10)
      else (part.type = token), (weight += 1)
    }
    parts.push(part)
  }
  return parts.length && !child ? { text: text.trim().replace(/\s+/g, ' '), parts, weight } : null
}

/** Separa declarações; serve para o corpo de uma regra e para o atributo `style`. */
export function parseDeclarations(text: string, base = 0): Declaration[] {
  const list: Declaration[] = []
  for (const piece of text.matchAll(/(?:"[^"\n]*"|'[^'\n]*'|\([^)]*\)|[^;"'(]|["'(])+/g)) {
    const found = /^(\s*)([\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(piece[0])
    if (!found?.[3]) continue
    const start = base + piece.index + found[1].length
    list.push({ name: found[2].toLowerCase().startsWith('--') ? found[2] : found[2].toLowerCase(), value: found[3], start, end: base + piece.index + piece[0].trimEnd().length })
  }
  return list
}

export function parseUss(source: string): Sheet {
  const text = blank(source)
  const sheet: Sheet = { rules: [], imports: [] }
  let at = 0
  for (;;) {
    const start = at + /^\s*/.exec(text.slice(at))![0].length
    if (start >= text.length) return sheet
    if (text[start] === '@' || text[start] === '}') {
      const end = text[start] === '}' ? start : text.indexOf(';', start)
      const found = /^@import\s+(?:url\(\s*)?["']?([^"')]+)/.exec(text.slice(start, end < 0 ? undefined : end))
      if (found) sheet.imports.push(found[1].trim())
      if (end < 0) return sheet
      at = end + 1
      continue
    }
    const open = text.indexOf('{', start)
    if (open < 0) return sheet
    const close = text.indexOf('}', open)
    const end = close < 0 ? text.length : close
    // Uma chave que abre antes desta fechar indica que faltou fechar: a regra acaba ali.
    const next = text.indexOf('{', open + 1)
    const cut = next >= 0 && next < end ? text.lastIndexOf('\n', next) : -1
    const bodyEnd = cut > open ? cut : end
    const selectors = text.slice(start, open).split(',').flatMap((s) => parseSelector(s) ?? [])
    sheet.rules.push({ selectors, declarations: parseDeclarations(text.slice(open + 1, bodyEnd), open + 1), start, end: Math.min(bodyEnd + 1, text.length) })
    at = bodyEnd + (bodyEnd === end ? 1 : 0)
  }
}

export const ruleAt = (sheet: Sheet, offset: number): Rule | undefined => sheet.rules.find((r) => offset >= r.start && offset <= r.end)

/** O que o seletor precisa saber de um elemento. */
export interface Matchable {
  type: string
  name: string
  classes: Set<string>
  parent: Matchable | null
  states: Set<string>
}

function fits(part: Compound, el: Matchable, anyState: boolean): boolean {
  return (
    (part.type === null || part.type === el.type) &&
    (part.id === null || part.id === el.name) &&
    part.classes.every((c) => el.classes.has(c)) &&
    part.pseudos.every((p) => el.states.has(p) || (anyState && p !== 'root'))
  )
}

/** Com `anyState`, aceita também o que só valeria com :hover, :checked e afins. */
export function matches({ parts }: Selector, el: Matchable, anyState = false): boolean {
  const from = (index: number, node: Matchable | null): boolean => {
    if (!node || !fits(parts[index], node, anyState)) return false
    if (index === 0) return true
    if (parts[index].child) return from(index - 1, node.parent)
    for (let up = node.parent; up; up = up.parent) if (from(index - 1, up)) return true
    return false
  }
  return from(parts.length - 1, el)
}
