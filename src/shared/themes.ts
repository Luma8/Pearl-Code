// Todas as cores do editor: interface, código, terminal e barra de título saem daqui.

interface Base {
  /** Nome no seletor. */
  label: string
  /** Data e museu do quadro de onde vieram as cores. */
  work?: string
  light: boolean
  /** Fundo da janela, dos blocos e do que flutua sobre eles. */
  frame: string
  bg: string
  raised: string
  text: string
  /** Cor viva dos indicadores; não precisa ser legível como texto. */
  glow: string
  /** A mesma ideia, legível como texto. */
  accent: string
  /** Luz no canto de cima; sem ela, o brilho usa a cor do projeto aberto. */
  window?: string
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

/** Tons entre o fundo e o texto: calculados quando o tema não os define. */
interface Tones {
  muted: string
  faint: string
  field: string
  hover: string
  active: string
  border: string
  line: string
  indent: string
  indentActive: string
  selection: string
  selectionSoft: string
}

export type Theme = Base & Tones

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** Mistura duas cores #rrggbb; `amount` é quanto entra da segunda. */
export function mix(a: string, b: string, amount: number): string {
  const [from, to] = [channels(a), channels(b)]
  return '#' + from.map((c, i) => Math.round(c + (to[i] - c) * amount).toString(16).padStart(2, '0')).join('')
}

/** Contraste da WCAG entre duas cores: de 1 (iguais) a 21 (preto no branco). */
export function contrast(a: string, b: string): number {
  const light = (hex: string): number => {
    const [r, g, b] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [x, y] = [light(a), light(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

function theme(t: Base & Partial<Tones>): Theme {
  const tone = (dark: number, light = dark): string => mix(t.bg, t.text, t.light ? light : dark)
  return {
    muted: tone(0.6, 0.8),
    faint: tone(0.27, 0.38),
    field: t.light ? mix(t.bg, t.frame, 0.45) : mix(t.bg, t.frame, 0.65),
    hover: tone(0.06, 0.05),
    active: tone(0.13, 0.11),
    border: tone(0.11, 0.14),
    line: tone(0.035, 0.035),
    indent: tone(0.08, 0.09),
    indentActive: tone(0.26, 0.3),
    selection: mix(t.bg, t.glow, t.light ? 0.3 : 0.28),
    selectionSoft: mix(t.bg, t.glow, t.light ? 0.16 : 0.14),
    ...t
  }
}

export const themes = {
  'pearl-dark': theme({
    label: 'Pearl escuro',
    light: false,
    frame: '#0d0f14',
    bg: '#171a21',
    raised: '#20242d',
    text: '#d8dde8',
    glow: '#45d0ff',
    accent: '#45d0ff',
    ochre: '#e9c37a',
    comment: '#808aa1',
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
    yellow: '#f0c766',
    muted: '#8d95a8',
    faint: '#4a5369',
    field: '#101319',
    hover: '#222731',
    active: '#2d3442',
    border: '#272c37',
    line: '#1d212a',
    indent: '#222735',
    indentActive: '#465069',
    selection: '#33415f',
    selectionSoft: '#262f44'
  }),
  'pearl-light': theme({
    label: 'Pearl claro',
    light: true,
    frame: '#e5e8ef',
    bg: '#ffffff',
    raised: '#ffffff',
    text: '#252b3a',
    glow: '#45d0ff',
    accent: '#00708f',
    ochre: '#8f5f00',
    comment: '#687186',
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
    yellow: '#8f5f00',
    muted: '#5d667b',
    faint: '#a9b1c2',
    field: '#f4f6fa',
    hover: '#eef1f6',
    active: '#dfe5f0',
    border: '#dbe0ea',
    line: '#f4f6fa',
    indent: '#e8ebf2',
    indentActive: '#b9c1d2',
    selection: '#cfdcf7',
    selectionSoft: '#e4eaf6'
  }),

  // Fundo quase preto, o azul do turbante, o ocre do casaco e o rosado dos lábios.
  'vermeer-brinco': theme({
    label: 'Moça com Brinco de Pérola',
    work: 'c. 1665, Mauritshuis',
    light: false,
    frame: '#0f0b07',
    bg: '#1a1510',
    raised: '#261f17',
    text: '#eadfcd',
    glow: '#7fb4dc',
    accent: '#8fbfe3',
    window: '#debfa033',
    ochre: '#e0b878',
    comment: '#93836d',
    keyword: '#8fbfe3',
    string: '#d9bc82',
    number: '#e89b84',
    type: '#a9c4cf',
    fn: '#f3dfb4',
    tag: '#e39286',
    property: '#c9d3d6',
    operator: '#ab9c86',
    red: '#f0776a',
    green: '#a9bf83',
    yellow: '#e8bd63'
  }),
  // Penumbra esverdeada do gabinete, o dourado da luz sobre o globo e o azul do manto.
  'vermeer-astronomo': theme({
    label: 'O Astrônomo',
    work: '1668, Museu do Louvre',
    light: false,
    frame: '#0d0e08',
    bg: '#181910',
    raised: '#232518',
    text: '#e0dcc0',
    glow: '#d6b95c',
    accent: '#dcc170',
    window: '#c8c19733',
    ochre: '#d9a866',
    comment: '#8a8a69',
    keyword: '#dcc170',
    string: '#a9bd80',
    number: '#dd9c6c',
    type: '#86bba8',
    fn: '#a9c8dc',
    tag: '#d68f76',
    property: '#c9c6a8',
    operator: '#a29f80',
    red: '#e8796a',
    green: '#9cbf76',
    yellow: '#e5bf57'
  }),
  // O vermelho do chapéu sobre azul quase preto, com a tapeçaria ao fundo.
  'vermeer-chapeu': theme({
    label: 'Moça com Chapéu Vermelho',
    work: 'c. 1669, National Gallery of Art',
    light: false,
    frame: '#0e0f13',
    bg: '#1a1c22',
    raised: '#262830',
    text: '#e3dcd2',
    glow: '#f0604f',
    accent: '#ff8070',
    window: '#c8403833',
    ochre: '#d6ad74',
    comment: '#8d8c91',
    keyword: '#ff8a7a',
    string: '#c9b98c',
    number: '#e6a468',
    type: '#8fb4cc',
    fn: '#f0cfa6',
    tag: '#e58fa0',
    property: '#b4c3d1',
    operator: '#a09c98',
    red: '#ff6f9a',
    green: '#9bbd8c',
    yellow: '#e3b65f'
  }),
  // O casaco de lápis-lazúli, as cadeiras azuis e o mapa cor de oliva.
  'vermeer-azul': theme({
    label: 'Mulher de Azul Lendo uma Carta',
    work: 'c. 1663, Rijksmuseum',
    light: false,
    frame: '#0b0f17',
    bg: '#141b27',
    raised: '#1e2838',
    text: '#dbe0e2',
    glow: '#6f9be8',
    accent: '#8db2f2',
    window: '#cdd0c92e',
    ochre: '#c9b98a',
    comment: '#7d8ba1',
    keyword: '#93b4f5',
    string: '#bdbe8c',
    number: '#d8aa82',
    type: '#93c3cf',
    fn: '#cfdcf5',
    tag: '#d99a94',
    property: '#b3c1d4',
    operator: '#94a1b3',
    red: '#f07f80',
    green: '#9dc08d',
    yellow: '#dcc071'
  }),
  // A parede de gesso, o avental azul-ultramar, o corpete amarelo e a saia de barro.
  'vermeer-leiteira': theme({
    label: 'A Leiteira',
    work: 'c. 1660, Rijksmuseum',
    light: true,
    frame: '#ddd5c3',
    bg: '#faf6ec',
    raised: '#fffcf5',
    text: '#33291d',
    glow: '#2f6fc0',
    accent: '#1b559e',
    window: '#fff7dccc',
    ochre: '#85590a',
    comment: '#766852',
    keyword: '#1b559e',
    string: '#5c6a1c',
    number: '#a3481f',
    type: '#22686b',
    fn: '#7c5206',
    tag: '#9c3226',
    property: '#44566b',
    operator: '#6b5d48',
    red: '#b8301f',
    green: '#4c7322',
    yellow: '#8a5c00'
  }),
  // Nuvens claras, o azul do céu e os telhados de tijolo.
  'vermeer-delft': theme({
    label: 'Vista de Delft',
    work: 'c. 1660–1661, Mauritshuis',
    light: true,
    frame: '#d3dde8',
    bg: '#f8f9f8',
    raised: '#ffffff',
    text: '#2d2a28',
    glow: '#d9743f',
    accent: '#a84a1c',
    window: '#e5b89266',
    ochre: '#85600f',
    comment: '#696d6b',
    keyword: '#a84a1c',
    string: '#55691f',
    number: '#96455f',
    type: '#21687f',
    fn: '#2b5f9e',
    tag: '#a03a30',
    property: '#4a5a70',
    operator: '#62605c',
    red: '#bd2c2c',
    green: '#3f7530',
    yellow: '#85600f'
  })
} satisfies Record<string, Theme>

export type ThemeName = keyof typeof themes
export const themeNames = Object.keys(themes) as ThemeName[]
export const themeOf = (name: ThemeName): Theme => themes[name]
