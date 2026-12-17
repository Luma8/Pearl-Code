/** O que existe no UXML e no USS, para sugestões e avisos. */

const list = (text: string): string[] => text.trim().split(/\s+/)

// ---------------------------------------------------------------- USS

const LENGTH = ['auto']
const ALIGN = list('auto flex-start center flex-end stretch')
const COLOR = list('transparent white black')
const sides = (pattern: string, values: string[]): [string, string[]][] => list('top right bottom left').map((side) => [pattern.replace('*', side), values])

/** Propriedade → valores fixos que ela aceita. Cores e medidas completam com outras sugestões. */
export const PROPERTIES = new Map<string, string[]>([
  ['width', LENGTH],
  ['height', LENGTH],
  ['min-width', LENGTH],
  ['min-height', LENGTH],
  ['max-width', ['none']],
  ['max-height', ['none']],
  ['aspect-ratio', LENGTH],
  ['margin', LENGTH],
  ...sides('margin-*', LENGTH),
  ['padding', []],
  ...sides('padding-*', []),
  ['position', list('relative absolute')],
  ...sides('*', LENGTH),
  ['display', list('flex none')],
  ['visibility', list('visible hidden')],
  ['overflow', list('visible hidden')],
  ['opacity', []],
  ['flex', list('none auto initial')],
  ['flex-direction', list('row column row-reverse column-reverse')],
  ['flex-wrap', list('nowrap wrap wrap-reverse')],
  ['flex-grow', []],
  ['flex-shrink', []],
  ['flex-basis', LENGTH],
  ['align-items', ALIGN],
  ['align-self', ALIGN],
  ['align-content', ALIGN],
  ['justify-content', list('flex-start center flex-end space-between space-around space-evenly')],
  ['color', COLOR],
  ['background-color', COLOR],
  ['background-image', list('none url() resource()')],
  ['background-size', list('auto cover contain')],
  ['background-position', list('center left right top bottom')],
  ['background-position-x', list('center left right')],
  ['background-position-y', list('center top bottom')],
  ['background-repeat', list('no-repeat repeat repeat-x repeat-y space round')],
  ['border-width', []],
  ...sides('border-*-width', []),
  ['border-color', COLOR],
  ...sides('border-*-color', COLOR),
  ['border-radius', []],
  ...list('top-left top-right bottom-right bottom-left').map((corner): [string, string[]] => [`border-${corner}-radius`, []]),
  ['font-size', []],
  ['letter-spacing', []],
  ['word-spacing', []],
  ['white-space', list('normal nowrap pre pre-wrap')],
  ['text-overflow', list('clip ellipsis')],
  ['text-shadow', []],
  ['translate', ['none']],
  ['rotate', ['none']],
  ['scale', ['none']],
  ['transform-origin', list('center left right top bottom')],
  ['filter', list('none blur() grayscale() sepia() tint() opacity() invert() contrast() hue-rotate()')],
  ['transition', []],
  ['transition-property', list('all none')],
  ['transition-duration', []],
  ['transition-delay', []],
  ['transition-timing-function', list('ease ease-in ease-out ease-in-out linear ease-in-sine ease-out-sine ease-in-out-sine ease-in-cubic ease-out-cubic ease-in-out-cubic ease-in-circ ease-out-circ ease-in-out-circ ease-in-elastic ease-out-elastic ease-in-out-elastic ease-in-back ease-out-back ease-in-out-back ease-in-bounce ease-out-bounce ease-in-out-bounce')],
  ['cursor', list('arrow text resize-vertical resize-horizontal link slide-arrow pan orbit zoom fps')],
  ['all', ['initial']],
  ['-unity-font', list('url() resource()')],
  ['-unity-font-definition', list('url() resource()')],
  ['-unity-font-style', list('normal italic bold bold-and-italic')],
  ['-unity-text-align', list('upper-left upper-center upper-right middle-left middle-center middle-right lower-left lower-center lower-right')],
  ['-unity-text-outline', []],
  ['-unity-text-outline-width', []],
  ['-unity-text-outline-color', COLOR],
  ['-unity-text-overflow-position', list('start middle end')],
  ['-unity-text-generator', list('standard advanced')],
  ['-unity-text-auto-size', list('none best-fit')],
  ['-unity-paragraph-spacing', []],
  ['-unity-editor-text-rendering-mode', list('sdf bitmap')],
  ['-unity-background-scale-mode', list('stretch-to-fill scale-and-crop scale-to-fit')],
  ['-unity-background-image-tint-color', COLOR],
  ['-unity-slice-left', []],
  ['-unity-slice-top', []],
  ['-unity-slice-right', []],
  ['-unity-slice-bottom', []],
  ['-unity-slice-scale', []],
  ['-unity-slice-type', list('sliced tiled')],
  ['-unity-overflow-clip-box', list('padding-box content-box')],
  ['-unity-material', list('none url() resource()')]
])

export const isColor = (property: string): boolean => /color$/.test(property)
export const PSEUDOS = list('hover active inactive focus selected disabled enabled checked root')

/** O que fazer no lugar de propriedades do CSS que o Unity não tem. */
export const INSTEAD: Record<string, string> = {
  gap: 'use margin nos filhos',
  'row-gap': 'use margin nos filhos',
  'column-gap': 'use margin nos filhos',
  'text-align': 'use -unity-text-align',
  'font-family': 'use -unity-font-definition',
  'font-weight': 'use -unity-font-style',
  'font-style': 'use -unity-font-style',
  background: 'use background-color ou background-image',
  border: 'use border-width e border-color',
  transform: 'use translate, rotate ou scale',
  'z-index': 'a ordem dos elementos no UXML decide quem fica na frente',
  'box-shadow': 'o Unity não tem sombra de caixa',
  'line-height': 'o Unity não tem altura de linha',
  grid: 'o Unity só tem flexbox'
}

// ---------------------------------------------------------------- UXML

const COMMON: Record<string, string[]> = {
  name: [],
  class: [],
  style: [],
  tooltip: [],
  'picking-mode': list('Position Ignore'),
  focusable: list('true false'),
  tabindex: [],
  enabled: list('true false'),
  'view-data-key': [],
  'data-source': [],
  'data-source-path': [],
  'language-direction': list('Inherit LTR RTL'),
  'usage-hints': list('None DynamicTransform GroupTransform MaskContainer DynamicColor')
}
const BOOL = list('true false')
const FIELD = { label: [], value: [], 'binding-path': [] }
const TEXT = { text: [], 'enable-rich-text': BOOL, 'parse-escape-sequences': BOOL, 'display-tooltip-when-elided': BOOL }
const NUMBER = { ...FIELD, 'max-length': [], 'is-delayed': BOOL, readonly: BOOL }
const SCROLL = list('Auto AlwaysVisible Hidden')
const LIST = {
  'fixed-item-height': [],
  'virtualization-method': list('FixedHeight DynamicHeight'),
  'selection-type': list('None Single Multiple'),
  'show-border': BOOL,
  'show-alternating-row-backgrounds': list('None ContentOnly All'),
  reorderable: BOOL,
  'binding-path': []
}

/** Elemento → descrição e atributos próprios. */
export const ELEMENTS: Record<string, [detail: string, attributes: Record<string, string[]>]> = {
  VisualElement: ['Caixa para agrupar e posicionar', {}],
  Label: ['Texto', TEXT],
  Button: ['Botão', { ...TEXT, 'icon-image': [] }],
  Image: ['Imagem', {}],
  ScrollView: ['Área com rolagem', { mode: list('Vertical Horizontal VerticalAndHorizontal'), 'vertical-scroller-visibility': SCROLL, 'horizontal-scroller-visibility': SCROLL, elasticity: [], 'touch-scroll-type': list('Unrestricted Elastic Clamped') }],
  ListView: ['Lista preenchida por código', { ...LIST, 'header-title': [], 'show-foldout-header': BOOL, 'show-add-remove-footer': BOOL, 'reorder-mode': list('Simple Animated') }],
  TreeView: ['Lista em árvore preenchida por código', LIST],
  MultiColumnListView: ['Tabela preenchida por código', LIST],
  MultiColumnTreeView: ['Tabela em árvore preenchida por código', LIST],
  TextField: ['Campo de texto', { ...NUMBER, password: BOOL, 'mask-character': [], multiline: BOOL, 'placeholder-text': [], 'hide-placeholder-on-focus': BOOL }],
  IntegerField: ['Campo de número inteiro', NUMBER],
  LongField: ['Campo de número inteiro grande', NUMBER],
  FloatField: ['Campo de número decimal', NUMBER],
  DoubleField: ['Campo de número decimal preciso', NUMBER],
  Vector2Field: ['Dois números: X e Y', FIELD],
  Vector3Field: ['Três números: X, Y e Z', FIELD],
  Vector4Field: ['Quatro números', FIELD],
  Toggle: ['Caixa de marcar', { ...FIELD, text: [], value: BOOL }],
  RadioButton: ['Opção única de um grupo', { ...FIELD, text: [], value: BOOL }],
  RadioButtonGroup: ['Grupo de opções', { ...FIELD, choices: [] }],
  ToggleButtonGroup: ['Grupo de botões de marcar', { label: [], 'is-multiple-selection': BOOL, 'allow-empty-selection': BOOL }],
  Slider: ['Controle deslizante', { ...FIELD, 'low-value': [], 'high-value': [], direction: list('Horizontal Vertical'), 'page-size': [], 'show-input-field': BOOL, inverted: BOOL, fill: BOOL }],
  SliderInt: ['Controle deslizante de inteiros', { ...FIELD, 'low-value': [], 'high-value': [], direction: list('Horizontal Vertical'), 'show-input-field': BOOL, inverted: BOOL }],
  MinMaxSlider: ['Intervalo com mínimo e máximo', { ...FIELD, 'min-value': [], 'max-value': [], 'low-limit': [], 'high-limit': [] }],
  ProgressBar: ['Barra de progresso', { title: [], value: [], 'low-value': [], 'high-value': [] }],
  DropdownField: ['Lista de escolha', { ...FIELD, choices: [], index: [] }],
  EnumField: ['Escolha de um enum', { ...FIELD, type: [], 'include-obsolete-values': BOOL }],
  Foldout: ['Seção que abre e fecha', { text: [], value: BOOL }],
  GroupBox: ['Grupo com título', { text: [] }],
  Box: ['Caixa com borda e fundo', {}],
  HelpBox: ['Aviso com ícone', { text: [], 'message-type': list('None Info Warning Error') }],
  TabView: ['Abas', { reorderable: BOOL }],
  Tab: ['Uma aba', { label: [], closeable: BOOL, 'icon-image': [] }],
  Template: ['Declara outro UXML para reutilizar', { name: [], src: [] }],
  Instance: ['Coloca na tela um modelo declarado', { template: [] }],
  AttributeOverrides: ['Muda atributos dentro de um modelo', { 'element-name': [] }],
  Style: ['Liga uma folha de estilo', { src: [] }]
}
/** Estes não são elementos da tela e não aceitam os atributos comuns. */
const LINKS = new Set(['Template', 'Style', 'AttributeOverrides'])

export function attributesOf(type: string): Record<string, string[]> {
  const own = ELEMENTS[type]?.[1] ?? {}
  return LINKS.has(type) ? own : { ...COMMON, ...own }
}
