/** Os elementos de uma tela e as partes internas dos controles do Unity. */
import { parseDeclarations, type Declaration, type Matchable, type Rule, type Sheet } from './uss.ts'
import type { UxmlNode } from './uxml.ts'

export interface LoadedSheet {
  /** null para o tema padrão. */
  path: string | null
  sheet: Sheet
}

/** Uma regra que vale para o elemento. `rule` é null no atributo `style`. */
export interface Applied {
  sheet: LoadedSheet | null
  rule: Rule | null
  selector: string
  declarations: Declaration[]
}

export interface StyleValue {
  value: string
  declaration: Declaration
  from: Applied
  /** Elemento em que a regra foi aplicada; é outro quando o valor foi herdado. */
  owner: UiElement
}

export interface UiElement extends Matchable {
  parent: UiElement | null
  children: UiElement[]
  /** Arquivo e trecho que criaram o elemento. null nas partes internas dos controles. */
  source: { path: string; node: UxmlNode } | null
  text: string | null
  /** Desenhado por código C# do projeto, que não roda aqui. */
  custom: boolean
  /** Conteúdo que o jogo coloca em tempo de execução. */
  filled: boolean
  glyph: 'check' | 'down' | 'up' | null
  sheets: LoadedSheet[]
  inline: Declaration[]
  applied: Applied[]
  style: Map<string, StyleValue>
  vars: Map<string, StyleValue>
}

const INPUTS = new Set('TextField IntegerField LongField UnsignedIntegerField UnsignedLongField FloatField DoubleField Hash128Field'.split(' '))
const POPUPS = new Set('DropdownField EnumField EnumFlagsField PopupField MaskField LayerField TagField'.split(' '))
const VECTORS: Record<string, string[]> = {
  Vector2Field: ['X', 'Y'],
  Vector2IntField: ['X', 'Y'],
  Vector3Field: ['X', 'Y', 'Z'],
  Vector3IntField: ['X', 'Y', 'Z'],
  Vector4Field: ['X', 'Y', 'Z', 'W'],
  RectField: ['X', 'Y', 'W', 'H']
}
/** Só mostram algo depois que o código entrega os dados. */
const FILLED = new Set('ListView TreeView MultiColumnListView MultiColumnTreeView'.split(' '))
/** Não têm uma classe própria. */
const PLAIN = new Set('VisualElement TemplateContainer BindableElement'.split(' '))
const TEXTS = new Set('Label TextElement Button RepeatButton'.split(' '))

export function createElement(type: string, classes = '', extra: Partial<UiElement> = {}): UiElement {
  return {
    type,
    name: '',
    classes: new Set(classes.split(/\s+/).filter(Boolean)),
    parent: null,
    states: new Set(),
    children: [],
    source: null,
    text: null,
    custom: false,
    filled: FILLED.has(type),
    glyph: null,
    sheets: [],
    inline: [],
    applied: [],
    style: new Map(),
    vars: new Map(),
    ...extra
  }
}

export function add(parent: UiElement, ...children: UiElement[]): UiElement {
  for (const child of children) {
    child.parent = parent
    parent.children.push(child)
  }
  return parent
}

const part = createElement
const box = (classes: string, extra?: Partial<UiElement>): UiElement => part('VisualElement', classes, extra)
const label = (text: string, classes: string): UiElement => part('Label', `unity-text-element unity-label ${classes}`, { text })
const tag = (el: UiElement, classes: string): void => classes.split(' ').forEach((c) => el.classes.add(c))
const percent = (value: number): string => `${Math.min(100, Math.max(0, value * 100))}%`

/** Cria as partes internas de um controle e devolve onde ficam os filhos escritos no UXML. */
export function dress(el: UiElement, get: (name: string) => string | undefined): UiElement {
  const { type } = el
  // `TextField` vira `unity-text-field`, o padrão de nomes do Unity.
  const block = type.replace(/(?<=[a-z\d])(?=[A-Z])/g, '-').toLowerCase()
  const number = (name: string, fallback: number): number => {
    const value = parseFloat(get(name) ?? '')
    return Number.isFinite(value) ? value : fallback
  }
  const field = (): void => {
    tag(el, 'unity-base-field')
    const text = get('label')
    if (text) add(el, label(text, `unity-base-field__label unity-${block}__label`))
    else tag(el, 'unity-base-field--no-label')
  }
  const input = (value: string): UiElement =>
    add(
      part('TextInput', `unity-base-text-field__input unity-base-field__input unity-base-text-field__input--${get('multiline') === 'true' ? 'multiline' : 'single-line'} unity-${block}__input`, {
        name: 'unity-text-input'
      }),
      part('TextElement', 'unity-text-element unity-text-element--inner-input-field-component', { text: value })
    )

  if (TEXTS.has(type)) {
    tag(el, type === 'TextElement' ? 'unity-text-element' : `unity-text-element unity-${block}`)
    el.text = get('text') ?? ''
  } else if (type === 'Toggle' || type === 'RadioButton') {
    tag(el, `unity-${block}`)
    field()
    const checked = get('value') === 'true'
    if (checked) el.states.add('checked')
    const mark = box(`unity-${block}__checkmark`, { name: 'unity-checkmark', glyph: checked && type === 'Toggle' ? 'check' : null })
    const area = box(`unity-base-field__input unity-${block}__input`)
    add(area, type === 'Toggle' ? mark : add(box('unity-radio-button__checkmark-background'), mark))
    if (get('text')) add(area, label(get('text')!, `unity-${block}__text`))
    add(el, area)
  } else if (INPUTS.has(type)) {
    tag(el, `unity-base-text-field unity-${block}`)
    field()
    const value = get('value') || (type === 'TextField' ? (get('placeholder-text') ?? '') : '0')
    add(el, input(get('password') === 'true' ? '*'.repeat(value.length) : value))
  } else if (VECTORS[type]) {
    tag(el, `unity-composite-field unity-${block}`)
    field()
    const area = box('unity-base-field__input unity-composite-field__input')
    for (const axis of VECTORS[type]) {
      const name = label(axis, 'unity-base-field__label')
      name.inline = parseDeclarations('width: auto')
      const one = part('FloatField', 'unity-base-field unity-base-text-field unity-float-field unity-composite-field__field', {
        inline: parseDeclarations('flex-grow: 1; flex-basis: 0')
      })
      add(area, add(one, name, input(get(axis.toLowerCase()) ?? '0')))
    }
    add(el, area)
  } else if (POPUPS.has(type)) {
    tag(el, `unity-base-popup-field unity-popup-field unity-${block}`)
    field()
    const text = (get('choices') ?? '').split(',')[number('index', -1)]?.trim() ?? get('value') ?? ''
    add(
      el,
      add(
        box('unity-base-popup-field__input unity-base-field__input unity-popup-field__input'),
        part('PopupTextElement', 'unity-text-element unity-base-popup-field__text', { text }),
        box('unity-base-popup-field__arrow', { glyph: 'down' })
      )
    )
  } else if (type === 'Slider' || type === 'SliderInt') {
    const vertical = get('direction') === 'Vertical'
    tag(el, `unity-base-slider unity-base-slider--${vertical ? 'vertical' : 'horizontal'} unity-${block}`)
    field()
    const low = number('low-value', 0)
    const at = percent((number('value', low) - low) / (number('high-value', 10) - low || 1))
    // O puxador percorre o trilho sem sair dele, por isso recua na proporção em que avança.
    const place = parseDeclarations(vertical ? `bottom: ${at}; translate: 0 ${at}` : `left: ${at}; translate: -${at} 0`)
    const track = box('unity-base-slider__drag-container', { name: 'unity-drag-container' })
    add(track, box('unity-base-slider__tracker', { name: 'unity-tracker' }), box('unity-base-slider__dragger', { name: 'unity-dragger', inline: place }))
    add(el, add(box(`unity-base-field__input unity-base-slider__input unity-${block}__input`), track))
  } else if (type === 'ProgressBar') {
    tag(el, 'unity-progress-bar')
    const low = number('low-value', 0)
    const at = (number('value', 0) - low) / (number('high-value', 100) - low || 1)
    add(
      el,
      add(
        box('unity-progress-bar__container', { name: 'unity-progress-bar' }),
        add(
          box('unity-progress-bar__background'),
          box('unity-progress-bar__progress', { inline: parseDeclarations(`right: ${percent(1 - at)}`) }),
          add(box('unity-progress-bar__title-container'), label(get('title') ?? '', 'unity-progress-bar__title'))
        )
      )
    )
  } else if (type === 'Foldout') {
    tag(el, 'unity-foldout')
    const opened = get('value') !== 'false'
    const content = box('unity-foldout__content', { name: 'unity-content', inline: parseDeclarations(opened ? '' : 'display: none') })
    const toggle = part('Toggle', 'unity-toggle unity-base-field unity-base-field--no-label unity-foldout__toggle')
    if (opened) toggle.states.add('checked')
    const arrow = box('unity-toggle__checkmark unity-foldout__checkmark', {
      name: 'unity-checkmark',
      glyph: 'down',
      inline: parseDeclarations(opened ? '' : 'rotate: -90deg')
    })
    const title = label(get('text') ?? '', 'unity-toggle__text unity-foldout__text')
    add(el, add(toggle, add(box('unity-base-field__input unity-toggle__input unity-foldout__input'), arrow, title)), content)
    return content
  } else if (type === 'GroupBox') {
    tag(el, 'unity-group-box')
    if (get('text')) add(el, label(get('text')!, 'unity-group-box__label'))
  } else if (type === 'ScrollView') {
    const mode = get('mode') ?? 'Vertical'
    tag(el, `unity-scroll-view unity-scroll-view--${mode === 'VerticalAndHorizontal' ? 'vertical-horizontal' : mode.toLowerCase()}`)
    const content = box('unity-scroll-view__content-container', { name: 'unity-content-container' })
    const row = box('unity-scroll-view__content-and-vertical-scroll-container', { name: 'unity-content-and-vertical-scroll-container' })
    add(row, add(box('unity-scroll-view__content-viewport', { name: 'unity-content-viewport' }), content))
    if (mode !== 'Horizontal' && get('vertical-scroller-visibility') !== 'Hidden') {
      const bar = part('Scroller', 'unity-scroller unity-scroller--vertical unity-scroll-view__vertical-scroller')
      add(
        bar,
        part('RepeatButton', 'unity-scroller__low-button', { name: 'unity-low-button', glyph: 'up' }),
        add(box('unity-scroller__slider', { name: 'unity-slider' }), box('unity-scroller__dragger', { name: 'unity-dragger' })),
        part('RepeatButton', 'unity-scroller__high-button', { name: 'unity-high-button', glyph: 'down' })
      )
      add(row, bar)
    }
    add(el, row)
    return content
  } else if (type === 'HelpBox') {
    tag(el, 'unity-help-box unity-box')
    add(el, label(get('text') ?? '', 'unity-help-box__label'))
  } else if (!PLAIN.has(type)) tag(el, `unity-${block}`)
  return el
}
