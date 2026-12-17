/** Leitor de UXML que guarda onde cada coisa está no texto e tolera arquivos pela metade. */

export interface Attribute {
  name: string
  value: string
  start: number
  valueStart: number
  valueEnd: number
}

export interface UxmlNode {
  /** Como está escrito, com prefixo: `ui:Label`. */
  tag: string
  /** Só o nome: `Label`. */
  type: string
  /** O namespace do prefixo, se foi declarado. */
  space: string
  attributes: Attribute[]
  children: UxmlNode[]
  parent: UxmlNode | null
  start: number
  /** Fim da etiqueta de abertura. */
  openEnd: number
  end: number
}

export interface UxmlError {
  message: string
  start: number
  end: number
}

export interface Uxml {
  root: UxmlNode | null
  error: UxmlError | null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const decode = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0
    if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : whole
    return ENTITIES[name] ?? whole
  })

export const attribute = (node: UxmlNode, name: string): string | undefined => node.attributes.find((a) => a.name === name)?.value

const NAME = /[\p{L}_][\p{L}\p{N}_.:-]*/uy
const SPACE = /\s*/y

function match(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at
  return pattern.exec(text)?.[0] ?? ''
}

export function parseUxml(text: string): Uxml {
  let root: UxmlNode | null = null
  let error: UxmlError | null = null
  const open: UxmlNode[] = []
  const spaces: Record<string, string> = {}
  const fail = (message: string, start: number, end = start + 1): void => void (error ??= { message, start, end })

  let at = 0
  while (at < text.length) {
    const start = text.indexOf('<', at)
    if (start < 0) break
    const skip = [['<!--', '-->'], ['<?', '?>'], ['<![CDATA[', ']]>'], ['<!', '>']].find(([from]) => text.startsWith(from, start))
    if (skip) {
      const end = text.indexOf(skip[1], start + skip[0].length)
      if (end < 0) {
        fail(skip[0] === '<!--' ? 'Este comentário não foi fechado com -->.' : 'Este trecho não foi fechado.', start, start + skip[0].length)
        break
      }
      at = end + skip[1].length
      continue
    }

    if (text[start + 1] === '/') {
      const tag = match(NAME, text, start + 2)
      const close = text.indexOf('>', start)
      const end = close < 0 ? text.length : close + 1
      const index = open.findLastIndex((n) => n.tag === tag)
      if (index < 0) fail(`</${tag}> fecha algo que não foi aberto.`, start, end)
      else {
        if (index < open.length - 1) fail(`Falta fechar <${open.at(-1)!.tag}>.`, open.at(-1)!.start, open.at(-1)!.openEnd)
        for (const node of open.splice(index)) node.end = end
      }
      at = end
      continue
    }

    const tag = match(NAME, text, start + 1)
    if (!tag) {
      fail('Falta o nome do elemento depois de <.', start)
      at = start + 1
      continue
    }
    const node: UxmlNode = { tag, type: '', space: '', attributes: [], children: [], parent: open.at(-1) ?? null, start, openEnd: 0, end: 0 }
    at = start + 1 + tag.length
    let closed = false
    for (;;) {
      at += match(SPACE, text, at).length
      if (text.startsWith('/>', at)) {
        closed = true
        at += 2
        break
      }
      if (text[at] === '>') {
        at++
        break
      }
      const name = match(NAME, text, at)
      if (!name) {
        // Outro elemento começou antes de este terminar.
        fail(`Falta fechar a etiqueta <${tag}> com > ou />.`, start, start + 1 + tag.length)
        closed = true
        break
      }
      const from = at
      at += name.length
      at += match(SPACE, text, at).length
      if (text[at] !== '=') {
        fail(`O atributo ${name} está sem valor.`, from, from + name.length)
        continue
      }
      at += 1 + match(SPACE, text, at + 1).length
      const quote = text[at]
      if (quote !== '"' && quote !== "'") {
        fail(`O valor de ${name} precisa estar entre aspas.`, from, from + name.length)
        continue
      }
      const valueEnd = text.indexOf(quote, at + 1)
      const raw = valueEnd < 0 ? '' : text.slice(at + 1, valueEnd)
      if (valueEnd < 0 || raw.includes('<')) {
        fail(`Falta fechar as aspas de ${name}.`, from, from + name.length)
        const line = text.indexOf('\n', at)
        at = line < 0 ? text.length : line
        continue
      }
      // Como no XML, uma quebra de linha dentro do valor vira espaço.
      node.attributes.push({ name, value: decode(raw.replace(/\r\n|[\r\n\t]/g, ' ')), start: from, valueStart: at + 1, valueEnd })
      if (name === 'xmlns') spaces[''] = raw
      else if (name.startsWith('xmlns:')) spaces[name.slice(6)] = raw
      at = valueEnd + 1
    }
    node.openEnd = node.end = at
    const colon = tag.indexOf(':')
    const full = tag.slice(colon + 1)
    const dot = full.lastIndexOf('.')
    node.type = full.slice(dot + 1)
    // Também é possível escrever o nome completo: <UnityEngine.UIElements.Label>.
    node.space = spaces[colon < 0 ? '' : tag.slice(0, colon)] ?? (dot < 0 ? '' : full.slice(0, dot))
    if (node.parent) node.parent.children.push(node)
    else if (!root) root = node
    else fail('O arquivo só pode ter um elemento na raiz.', start, start + 1 + tag.length)
    if (!closed) open.push(node)
  }
  if (open.length) {
    const last = open.at(-1)!
    fail(`Falta fechar <${last.tag}>.`, last.start, last.openEnd)
    for (const node of open) node.end = text.length
  }
  if (!root) fail('O arquivo não tem nenhum elemento.', 0, Math.min(1, text.length))
  return { root, error }
}

/** O elemento mais interno que contém a posição. */
export function nodeAt(root: UxmlNode | null, offset: number): UxmlNode | null {
  if (!root || offset < root.start || offset > root.end) return null
  for (const child of root.children) if (offset >= child.start && offset < child.end) return nodeAt(child, offset)
  return root
}

/** O que está sendo escrito antes do cursor. */
export type Writing =
  | { kind: 'tag'; typed: string }
  | { kind: 'close'; typed: string }
  | { kind: 'attribute'; tag: string; typed: string; present: string[] }
  | { kind: 'value'; tag: string; name: string; typed: string }

export function writingAt(text: string, offset: number): Writing | null {
  const before = text.slice(0, offset)
  if (before.lastIndexOf('<!--') > before.lastIndexOf('-->')) return null
  const start = before.lastIndexOf('<')
  if (start < 0) return null
  const typed = before.slice(start + 1)
  if (/^[?!]/.test(typed)) return null
  if (typed.startsWith('/')) return /^\/[\w:.]*$/.test(typed) ? { kind: 'close', typed: typed.slice(1) } : null
  const tag = /^[\p{L}\p{N}_:.-]*/u.exec(typed)![0]
  if (tag.length === typed.length) return { kind: 'tag', typed }
  const present: string[] = []
  const rest = typed.slice(tag.length).replace(/\s+([\w:.-]+)\s*=\s*(?:"[^"]*"|'[^']*')/g, (_, name) => {
    present.push(name)
    return ''
  })
  const value = /^\s+([\w:.-]+)\s*=\s*(?:"([^"]*)|'([^']*))$/.exec(rest)
  if (value) return { kind: 'value', tag, name: value[1], typed: value[2] ?? value[3] }
  const name = /^\s+([\w:.-]*)$/.exec(rest)
  return name ? { kind: 'attribute', tag, typed: name[1], present } : null
}
