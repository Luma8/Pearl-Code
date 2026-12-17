/** Desenha a tela já montada com elementos da página, imitando as regras de layout do Unity. */
import type { StyleValue, UiElement } from './controls.ts'
import { walk } from './screen.ts'

/** Imagens e fontes já carregadas, pelo endereço e pelo arquivo em que ele está escrito. */
export interface Assets {
  font: (url: string, from: string) => string | null
  image: (url: string, from: string) => string | null
}

/** Medidas: no USS um número sem unidade vale pixels. */
const LENGTHS = new Set(
  ('width height min-width min-height max-width max-height top right bottom left flex-basis font-size ' +
    ['top', 'right', 'bottom', 'left'].map((s) => `margin-${s} padding-${s} border-${s}-width`).join(' ') +
    ' ' +
    ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => `border-${c}-radius`).join(' ')).split(' ')
)
/** Propriedades que o navegador entende do mesmo jeito. */
const SAME = new Set([
  ...LENGTHS,
  ...('position flex-direction flex-wrap flex-grow flex-shrink align-items align-self align-content justify-content opacity visibility overflow color background-color ' +
    'border-top-color border-right-color border-bottom-color border-left-color background-size background-position background-repeat background-position-x background-position-y ' +
    'translate rotate scale transform-origin text-shadow white-space text-overflow aspect-ratio filter').split(' ')
])

/** Ponto de partida de todo elemento: o flexbox do Unity, que não é igual ao do CSS. */
export const BASE_CSS = `
:host { all: initial; display: block; }
.e { box-sizing: border-box; display: flex; flex-direction: column; flex: 0 1 auto; align-items: stretch; align-content: flex-start;
  position: relative; min-width: 0; min-height: 0; margin: 0; padding: 0; border: 0 solid transparent; background: no-repeat center / 100% 100%;
  text-decoration: none; cursor: default; user-select: none; }
.t { flex: none; max-width: 100%; white-space: inherit; }
.t.nowrap { max-width: none; width: max-content; }
.t.over { position: absolute; inset: 0; display: flex; flex-direction: column; }
.layer { position: absolute; inset: 0; z-index: -1; border: 0 solid transparent; }
.scroll { scrollbar-width: none; }
svg { width: 100%; height: 100%; display: block; }
`

const GLYPHS = { check: 'M4 12.5 9.5 18 20 6.5', down: 'M6 8h12l-6 9z', up: 'M6 16h12l-6-9z' }

/** Endereço dentro de url("…") ou resource("…"). */
export function addressIn(value: string): string | null {
  const found = /^(url|resource)\(\s*["']?([^"')]+)["']?\s*\)$/.exec(value)
  return found ? (found[1] === 'resource' ? `resource:${found[2]}` : found[2]) : null
}
export const originOf = (entry: StyleValue): string => entry.from.sheet?.path ?? entry.owner.source?.path ?? ''

/** Tudo o que a tela precisa carregar antes de ser desenhada. */
export function assetsOf(root: UiElement): { kind: 'font' | 'image'; url: string; from: string }[] {
  const found = new Map<string, { kind: 'font' | 'image'; url: string; from: string }>()
  for (const el of walk(root))
    for (const [name, kind] of [['-unity-font', 'font'], ['-unity-font-definition', 'font'], ['background-image', 'image']] as const) {
      const entry = el.style.get(name)
      const url = entry && addressIn(entry.value)
      if (url) found.set(`${url}|${originOf(entry)}`, { kind, url, from: originOf(entry) })
    }
  return [...found.values()]
}

/** Marcações que o Unity aceita no meio do texto, como <b> e <color=#FF0000>. */
function richText(text: string, target: HTMLElement): void {
  const stack: { tag: string; node: HTMLElement }[] = [{ tag: '', node: target }]
  const styles: Record<string, (value: string) => [string, string] | null> = {
    b: () => ['font-weight', 'bold'],
    i: () => ['font-style', 'italic'],
    u: () => ['text-decoration', 'underline'],
    s: () => ['text-decoration', 'line-through'],
    color: (value) => ['color', value],
    size: (value) => ['font-size', /^[\d.]+$/.test(value) ? `${value}px` : value],
    uppercase: () => ['text-transform', 'uppercase'],
    lowercase: () => ['text-transform', 'lowercase']
  }
  let last = 0
  const write = (end: number): void => void (end > last && stack.at(-1)!.node.append(text.slice(last, end)))
  for (const found of text.matchAll(/<(\/?)([a-z]+)(?:=?["']?(#?[^"'<>]*)["']?)?\s*\/?>/gi)) {
    const [whole, close, name, value = ''] = found
    const tag = name.toLowerCase()
    if (tag !== 'br' && !styles[tag]) continue
    write(found.index)
    last = found.index + whole.length
    if (tag === 'br') stack.at(-1)!.node.append('\n')
    else if (close) {
      const index = stack.findLastIndex((s) => s.tag === tag)
      if (index > 0) stack.length = index
    } else {
      const node = document.createElement('span')
      const style = styles[tag](value)
      if (style) node.style.setProperty(...style)
      stack.at(-1)!.node.append(node)
      stack.push({ tag, node })
    }
  }
  write(text.length)
}

const PLACE: Record<string, string> = { left: 'flex-start', center: 'center', right: 'flex-end', upper: 'flex-start', middle: 'center', lower: 'flex-end' }

interface PaintOptions {
  assets: Assets
  /** Mostra também o que está com display: none, visibility: hidden ou opacity: 0. */
  reveal: boolean
}

export function isHidden(el: UiElement): boolean {
  const at = (name: string): string | undefined => el.style.get(name)?.value
  return at('display') === 'none' || at('visibility') === 'hidden' || parseFloat(at('opacity') ?? '1') === 0
}

/** Desenha dentro de `target` e devolve a qual elemento cada nó pertence. */
export function paint(root: UiElement, target: ParentNode, { assets, reveal }: PaintOptions): Map<Node, UiElement> {
  const nodes = new Map<Node, UiElement>()

  const draw = (el: UiElement, covered: boolean): HTMLElement => {
    const node = document.createElement('div')
    node.className = 'e'
    nodes.set(node, el)
    const { style } = node
    const at = (name: string): string | undefined => el.style.get(name)?.value
    for (const [name, { value }] of el.style) {
      // Só `background-image` carrega arquivos, e pelo caminho já conferido.
      if (!SAME.has(name) || /url\(/i.test(value)) continue
      style.setProperty(name, LENGTHS.has(name) && /^-?[\d.]+$/.test(value) ? `${value}px` : value)
    }
    if (at('overflow') === 'scroll') {
      style.overflow = 'auto'
      node.classList.add('scroll')
    }
    const size = at('font-size')
    style.fontSize = size && /^[\d.]+$/.test(size) ? `${size}px` : (size ?? '14px')

    // Texto: alinhamento nos dois eixos, fonte e contorno.
    const points = parseFloat(style.fontSize)
    const bold = (at('-unity-font-style') ?? '').includes('bold')
    // No Unity estes espaços são centésimos do tamanho da letra, e o negrito ganha mais sete.
    const gap = ((parseFloat(at('letter-spacing') ?? '0') + (bold ? 7 : 0)) * points) / 100
    const [vertical = 'upper', horizontal = 'left'] = (at('-unity-text-align') ?? 'upper-left').split('-')
    const fontName = el.style.has('-unity-font-definition') ? '-unity-font-definition' : '-unity-font'
    const font = el.style.get(fontName)
    const url = font && addressIn(font.value)
    const family = url && assets.font(url, originOf(font))
    style.fontFamily = `${family ? `"${family}", ` : ''}Arial, "Liberation Sans", sans-serif`
    style.lineHeight = family ? 'normal' : '1.148'
    style.fontWeight = bold ? 'bold' : 'normal'
    style.fontStyle = at('-unity-font-style')?.includes('italic') ? 'italic' : 'normal'
    const outline = parseFloat(at('-unity-text-outline-width') ?? '0')
    if (outline > 0) {
      style.setProperty('-webkit-text-stroke', `${outline}px ${at('-unity-text-outline-color') ?? 'black'}`)
      style.setProperty('paint-order', 'stroke fill')
    }

    // Imagem de fundo.
    const image = el.style.get('background-image')
    const address = image && addressIn(image.value)
    if (address) {
      const data = assets.image(address, originOf(image))
      if (data) {
        const slices = ['top', 'right', 'bottom', 'left'].map((s) => parseFloat(at(`-unity-slice-${s}`) ?? '0'))
        const sliced = slices.some((s) => s > 0)
        const tint = at('-unity-background-image-tint-color')
        const mode = at('-unity-background-scale-mode')
        if (mode === 'scale-and-crop') style.backgroundSize = 'cover'
        else if (mode === 'scale-to-fit') style.backgroundSize = 'contain'
        if (sliced || tint) {
          // Fica em uma camada própria, atrás do conteúdo, para não alterar a cor de fundo.
          const layer = document.createElement('div')
          layer.className = 'layer'
          if (sliced) {
            const scale = parseFloat(at('-unity-slice-scale') ?? '1') || 1
            const widths = slices.map((s) => `${s * scale}px`).join(' ')
            layer.style.borderWidth = widths
            layer.style.borderImage = `url("${data}") ${slices.join(' ')} fill / ${widths} stretch`
          } else {
            const place = `${style.backgroundPosition || 'center'} / ${style.backgroundSize || '100% 100%'} no-repeat`
            // Multiplica a imagem pela cor, só onde há imagem.
            layer.style.background = `linear-gradient(${tint}, ${tint}), url("${data}") ${place}`
            layer.style.backgroundBlendMode = 'multiply, normal'
            layer.style.setProperty('mask', `url("${data}") ${place}`)
          }
          node.append(layer)
          style.isolation = 'isolate'
        } else style.backgroundImage = `url("${data}")`
      } else node.dataset.missing = ''
    }

    const hidden = isHidden(el)
    if (at('display') === 'none') style.display = 'none'
    if (hidden && reveal) {
      style.display = 'flex'
      style.visibility = 'visible'
      style.opacity = covered ? '1' : '0.45'
    }

    if (el.text !== null) {
      const text = document.createElement('div')
      text.className = 't'
      const wrap = at('white-space') ?? 'normal'
      if (wrap === 'nowrap' || wrap === 'pre') text.classList.add('nowrap')
      // O Unity mantém as quebras de linha do texto mesmo quando não quebra sozinho.
      text.style.whiteSpace = wrap === 'nowrap' || wrap === 'pre' ? 'pre' : 'pre-wrap'
      text.style.textAlign = horizontal
      if (gap) {
        text.style.letterSpacing = `${gap}px`
        // O espaço fica só entre as letras, e não depois da última.
        text.style.marginRight = `${-gap}px`
      }
      text.style.wordSpacing = `${(parseFloat(at('word-spacing') ?? '0') * points) / 100}px`
      if (at('text-overflow') === 'ellipsis' && at('overflow') === 'hidden') text.style.cssText += ';max-width:100%;overflow:hidden;text-overflow:ellipsis'
      richText(el.text, text)
      if (el.children.length) {
        const over = document.createElement('div')
        over.className = 't over'
        over.style.justifyContent = PLACE[vertical]
        over.style.alignItems = PLACE[horizontal]
        over.append(text)
        node.append(over)
      } else {
        style.justifyContent = PLACE[vertical]
        style.alignItems = PLACE[horizontal]
        node.append(text)
      }
    }
    if (el.glyph) {
      node.insertAdjacentHTML(
        'beforeend',
        `<svg viewBox="0 0 24 24"><path d="${GLYPHS[el.glyph]}" ${el.glyph === 'check' ? 'fill="none" stroke="#323232" stroke-width="3"' : 'fill="#323232"'}/></svg>`
      )
    }
    for (const child of el.children) node.append(draw(child, covered || (hidden && reveal)))
    return node
  }

  target.append(draw(root, false))
  // A barra de rolagem só aparece quando o conteúdo não cabe.
  for (const [node, el] of nodes) {
    if (!el.classes.has('unity-scroll-view__vertical-scroller')) continue
    const view = (node as HTMLElement).previousElementSibling as HTMLElement
    if (view.scrollHeight <= view.clientHeight + 1) (node as HTMLElement).style.display = 'none'
  }
  return nodes
}
