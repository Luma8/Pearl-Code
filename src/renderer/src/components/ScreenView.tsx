import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronDown, CircleAlert, Eye, Maximize, Monitor, SunMedium, X } from 'lucide-react'
import type { UnityPanel } from '../../../shared/types'
import { activeTab, getEditor, openBeside } from '../editor'
import { attempt, basename, canonical, useStore } from '../store'
import { isColor, INSTEAD, PROPERTIES } from '../uitk/catalog'
import type { Applied, UiElement } from '../uitk/controls'
import { assets, loadAssets, loadText, onFilesChanged, panelFor, sources } from '../uitk/files'
import { assetsOf, BASE_CSS, isHidden, paint } from '../uitk/paint'
import { buildScreen, isSheet, panelSize, rulesFor, sheetOf, STATES, trailOf, uxmlOf, walk, written, type StateName } from '../uitk/screen'
import { matches, ruleAt, type Declaration } from '../uitk/uss'
import { nodeAt, type UxmlError } from '../uitk/uxml'
import { openMenu } from './Menu'

const SIZES: [label: string, width: number, height: number][] = [
  ['Full HD', 1920, 1080],
  ['Quad HD', 2560, 1440],
  ['4K', 3840, 2160],
  ['Ultrawide', 3440, 1440],
  ['Notebook', 1366, 768],
  ['Steam Deck', 1280, 800],
  ['Tablet', 2048, 1536],
  ['Celular deitado', 2400, 1080],
  ['Celular em pé', 1080, 2400]
]
const GROUNDS = { dark: 'escuro', light: 'claro', grid: 'xadrez' }
type Ground = keyof typeof GROUNDS

/** Escolhas que valem para todas as telas e sobrevivem à troca de aba. */
const choices = { size: 0, ground: 'dark' as Ground, reveal: false, zoom: null as number | null }
function useChoice<K extends keyof typeof choices>(key: K): [(typeof choices)[K], (value: (typeof choices)[K]) => void] {
  const [value, setValue] = useState(choices[key])
  return [value, (next) => setValue((choices[key] = next))]
}

interface Drawing {
  root: UiElement
  /** Elemento → nó na página. */
  nodes: Map<UiElement, HTMLElement>
  owners: Map<Node, UiElement>
  files: Set<string>
  warnings: string[]
  error: UxmlError | null
  panel: UnityPanel | null
}

const placeOf = (path: string, offset: number): { line: number; col: number } => {
  const lines = (sources.text(path) ?? '').slice(0, offset).split('\n')
  return { line: lines.length, col: lines.at(-1)!.length + 1 }
}
const nameOf = (el: UiElement): string => {
  const own = el.source?.node.attributes.find((a) => a.name === 'class')?.value.split(/\s+/).filter(Boolean) ?? []
  return el.type + (el.name && `#${el.name}`) + own.map((c) => `.${c}`).join('')
}
const hidden = (el: UiElement): boolean => isHidden(el) || (el.parent !== null && hidden(el.parent))
const atTrail = (root: UiElement, trail: string): UiElement | undefined =>
  trail.split('/').slice(1).reduce<UiElement | undefined>((el, index) => el?.children[Number(index)], root)

/** Tamanho nas unidades do USS, sem a escala com que a tela está sendo mostrada. */
function sizeOf(node: HTMLElement): string {
  const { host } = node.getRootNode() as ShadowRoot
  const scale = host.getBoundingClientRect().width / (host as HTMLElement).offsetWidth
  const box = node.getBoundingClientRect()
  return `${Math.round(box.width / scale)} × ${Math.round(box.height / scale)}`
}

/** Moldura sobre um elemento, desenhada por cima da tela. */
function Frame({ node, kind, label }: { node: HTMLElement; kind: string; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const frame = ref.current!
    const base = frame.parentElement!.getBoundingClientRect()
    const box = node.getBoundingClientRect()
    frame.style.cssText = `left:${box.left - base.left}px;top:${box.top - base.top}px;width:${box.width}px;height:${box.height}px`
    // O nome fica para dentro quando não há espaço acima ou à direita.
    frame.toggleAttribute('data-low', box.top - base.top < 22)
    frame.toggleAttribute('data-right', box.left - base.left > base.width / 2)
  })
  return (
    <div ref={ref} className={`frame ${kind}`}>
      {label && <span>{label} <b>{sizeOf(node)}</b></span>}
    </div>
  )
}

function Line({ declaration, rule, el, go }: { declaration: Declaration; rule: Applied; el: UiElement; go: (path: string, offset: number) => void }) {
  const { name, value, start } = declaration
  const map = name.startsWith('--') ? el.vars : el.style
  const wins = [...map.values()].some((entry) => entry.declaration === declaration)
  const unknown = !name.startsWith('--') && !PROPERTIES.has(name)
  const path = rule.sheet ? rule.sheet.path : (el.source?.path ?? null)
  const shown = [...map.values()].find((entry) => entry.declaration === declaration)?.value ?? value
  const title = unknown
    ? `O Unity não conhece esta propriedade${INSTEAD[name] ? `: ${INSTEAD[name]}` : ''}.`
    : wins
      ? shown !== value && value.includes('var(')
        ? `Valor: ${shown}`
        : undefined
      : 'Outra regra mais forte vale no lugar desta.'
  return (
    <button className="decl" data-off={!wins || unknown || undefined} title={title} disabled={!path} onClick={() => path && go(path, start)}>
      <span className="prop">{name}</span>
      {(isColor(name) || /^(#|rgb)/.test(shown)) && <i className="chip" style={{ background: shown }} />}
      <span className="value">{value}</span>
    </button>
  )
}

function Inspector({ el, forced, onState, onSelect, onClose, go, size }: {
  el: UiElement
  size: string
  forced: Set<StateName>
  onState: (state: StateName) => void
  onSelect: (el: UiElement) => void
  onClose: () => void
  go: (path: string, offset: number) => void
}) {
  const parents: UiElement[] = []
  for (let up = written(el.parent); up; up = written(up.parent)) parents.unshift(up)

  const own = el.applied.filter((a) => a.sheet?.path !== null).reverse()
  const standard = el.applied.filter((a) => a.sheet?.path === null).reverse()
  const known = new Set(el.applied.map((a) => a.rule))
  const other = rulesFor(el, true).filter((a) => a.sheet?.path && !known.has(a.rule))
  const inherited = new Map<Applied, { from: UiElement; names: Set<Declaration> }>()
  for (const { owner, from, declaration } of el.style.values())
    if (owner !== el && from.sheet?.path !== null) {
      const entry = inherited.get(from) ?? { from: owner, names: new Set() }
      entry.names.add(declaration)
      inherited.set(from, entry)
    }

  const header = (rule: Applied, owner = el) => {
    const path = rule.sheet ? rule.sheet.path : owner.source?.path
    const offset = rule.rule?.start ?? rule.declarations[0]?.start ?? 0
    return (
      <header>
        <code>{rule.rule ? rule.selector : 'Atributo style'}</code>
        {path && <button className="where" onClick={() => go(path, offset)}>{basename(path)}:{placeOf(path, offset).line}</button>}
      </header>
    )
  }
  return (
    <section className="inspector" aria-label="Elemento selecionado">
      <div className="inspector-head">
        <div className="crumbs">
          {parents.slice(-4).map((parent) => (
            <button key={trailOf(parent)} title={nameOf(parent)} onClick={() => onSelect(parent)}>{parent.name || parent.source!.node.type}</button>
          ))}
          <strong title={nameOf(el)}>{nameOf(el)}</strong>
        </div>
        <span className="count">{size}</span>
        <button className="icon" aria-label="Fechar detalhes" title="Fechar detalhes (Esc)" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="states" role="group" aria-label="Simular estado">
        <span>Simular</span>
        {STATES.map((state) => (
          <button key={state} aria-pressed={forced.has(state)} onClick={() => onState(state)}>:{state}</button>
        ))}
      </div>
      <div className="rules">
        {own.map((rule, i) => (
          <article key={i}>
            {header(rule)}
            {rule.declarations.map((d, j) => <Line key={j} declaration={d} rule={rule} el={el} go={go} />)}
          </article>
        ))}
        {!own.length && <p className="note">Nenhuma regra do projeto vale para este elemento.</p>}
        {[...inherited].map(([rule, { from, names }], i) => (
          <article key={`h${i}`}>
            <h3>Herdado de {from.name || from.source?.node.type || 'raiz'}</h3>
            {header(rule, from)}
            {[...names].map((d, j) => <Line key={j} declaration={d} rule={rule} el={el} go={go} />)}
          </article>
        ))}
        {other.length > 0 && (
          <article className="other">
            <h3>Só em outro estado</h3>
            {other.map((rule, i) => <div key={i}>{header(rule)}</div>)}
          </article>
        )}
        {standard.length > 0 && (
          <details>
            <summary>Padrão do Unity</summary>
            {standard.map((rule, i) => (
              <article key={i}>
                {header(rule)}
                {rule.declarations.map((d, j) => <Line key={j} declaration={d} rule={rule} el={el} go={go} />)}
              </article>
            ))}
          </details>
        )}
      </div>
    </section>
  )
}

/** Desenha um .uxml como ele aparece no jogo, ligado ao código aberto ao lado. */
export function ScreenView({ path, group }: { path: string; group: number }) {
  const view = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const [version, setVersion] = useState(0)
  const [size, setSize] = useChoice('size')
  const [ground, setGround] = useChoice('ground')
  const [reveal, setReveal] = useChoice('reveal')
  /** null ajusta ao espaço. */
  const [zoom, setZoom] = useChoice('zoom')
  const [room, setRoom] = useState<[number, number]>([0, 0])
  const [selected, setSelected] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  /** Elementos da regra em que o cursor está, no .uss. */
  const [marked, setMarked] = useState<string[]>([])
  const [forced, setForced] = useState<Set<StateName>>(new Set())
  const [, setScrolled] = useState(0)

  const [label, width, height] = SIZES[size]
  const [w, h] = panelSize([width, height], drawing?.panel ?? null)
  const fitted = Math.min(room[0] / w, room[1] / h)
  const scale = zoom ?? fitted
  const ready = drawing !== null && room[0] > 0

  // Redesenha quando algum arquivo da tela muda.
  const files = useRef<Set<string>>(new Set())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const stop = onFilesChanged((paths) => {
      if (paths && !paths.some((p) => files.current.has(p) || /\.(png|jpe?g|ttf|otf|asset|meta)$/i.test(p))) return
      clearTimeout(timer)
      timer = setTimeout(() => setVersion((v) => v + 1), 40)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])

  useEffect(() => {
    let current = true
    attempt(async () => {
      const [used, panel] = await Promise.all([loadText(path), panelFor(path)])
      const theme = panel?.theme ? canonical(panel.theme) : null
      if (theme) await loadText(theme, used)
      if (!current) return
      files.current = used
      const screen = buildScreen(path, { sources, theme, forced: selected ? new Map([[selected, forced]]) : undefined })
      const missing = await loadAssets(assetsOf(screen.root))
      if (!current) return
      const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
      const stage = document.createElement('div')
      stage.className = 'stage'
      const style = document.createElement('style')
      style.textContent = `${BASE_CSS}.stage { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; }`
      shadow.replaceChildren(style, stage)
      const owners = paint(screen.root, stage, { assets, reveal })
      const nodes = new Map([...owners].map(([node, el]) => [el, node as HTMLElement]))
      const text = sources.text(path)
      setDrawing({
        root: screen.root,
        nodes,
        owners,
        files: used,
        error: text === null ? null : uxmlOf(path, text).error,
        warnings: [...screen.warnings, ...missing.map((url) => `Não consegui abrir ${basename(url.replace(/[?#].*/, ''))}.`)],
        panel
      })
    })
    return () => {
      current = false
    }
  }, [path, version, reveal, forced, size])

  useLayoutEffect(() => {
    const measure = () => setRoom([view.current!.clientWidth - 24, view.current!.clientHeight - 24])
    const observer = new ResizeObserver(measure)
    observer.observe(view.current!)
    return () => observer.disconnect()
  }, [])

  // Ctrl+roda aproxima, mantendo parado o ponto sob o mouse.
  const anchor = useRef({ x: -1, y: -1, fx: 0, fy: 0, fresh: false })
  useEffect(() => {
    const space = view.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const frame = host.current!.parentElement!.getBoundingClientRect()
      const { clientX: x, clientY: y } = e
      // Perto da borda o ponto pode não ficar sob o mouse; com o mouse parado, o alvo continua o primeiro.
      if (anchor.current.x !== x || anchor.current.y !== y)
        anchor.current = { x, y, fx: (x - frame.left) / frame.width, fy: (y - frame.top) / frame.height, fresh: true }
      anchor.current.fresh = true
      const next = scale * Math.exp(-e.deltaY / 400)
      setZoom(next <= fitted ? null : Math.min(8, next))
    }
    space.addEventListener('wheel', wheel, { passive: false })
    return () => space.removeEventListener('wheel', wheel)
  })
  useLayoutEffect(() => {
    const { x, y, fx, fy, fresh } = anchor.current
    if (!fresh) return
    const frame = host.current!.parentElement!.getBoundingClientRect()
    view.current!.scrollLeft += frame.left + fx * frame.width - x
    view.current!.scrollTop += frame.top + fy * frame.height - y
    anchor.current.fresh = false
  }, [scale])

  // O cursor no código escolhe o elemento na tela.
  useEffect(() => {
    if (!drawing) return
    const follow = () => {
      const tab = activeTab()
      if (tab?.kind !== 'text' || !tab.path || !drawing.files.has(tab.path)) return
      const model = getEditor().getModel()
      const position = getEditor().getPosition()
      if (!model || !position) return
      // No recuo ou depois do fim da linha, vale o elemento que está nela.
      const { lineNumber } = position
      const first = model.getLineFirstNonWhitespaceColumn(lineNumber)
      const column = first ? Math.min(Math.max(position.column, first), model.getLineLastNonWhitespaceColumn(lineNumber) - 1) : position.column
      const offset = model.getOffsetAt({ lineNumber, column })
      const text = model.getValue()
      const all = [...walk(drawing.root)]
      if (isSheet(tab.path)) {
        const rule = ruleAt(sheetOf(tab.path, text), offset)
        const found = rule ? all.filter((el) => rule.selectors.some((s) => matches(s, el, true))) : []
        return setMarked(found.map(trailOf))
      }
      setMarked([])
      const node = nodeAt(uxmlOf(tab.path, text).root, offset)
      const found = all.filter((el) => el.source?.path === tab.path && el.source.node.start === node?.start)
      // Um modelo usado várias vezes tem vários elementos para a mesma linha: fica no que já estava.
      if (found.length) setSelected((last) => (last && found.some((el) => trailOf(el) === last) ? last : trailOf(found[0])))
    }
    follow()
    return useStore.subscribe((s, previous) => s.cursor !== previous.cursor && follow())
  }, [drawing])

  // Os estados simulados são do elemento em que foram ligados.
  useEffect(() => setForced((last) => (last.size ? new Set() : last)), [selected])

  const el = useMemo(() => (drawing && selected !== null ? atTrail(drawing.root, selected) : undefined), [drawing, selected])
  const go = (file: string, offset: number) => attempt(() => openBeside(file, placeOf(file, offset), group))

  const under = (e: PointerEvent): UiElement | null => {
    for (const node of host.current!.shadowRoot?.elementsFromPoint(e.clientX, e.clientY) ?? []) {
      for (let at: Node | null = node; at; at = at.parentNode) {
        const owner = drawing?.owners.get(at)
        if (owner) return written(owner)
      }
    }
    return null
  }
  const select = (target: UiElement) => {
    setSelected(trailOf(target))
    go(target.source!.path, target.source!.node.start)
  }

  const frame = (target: UiElement | undefined, kind: string, text?: string) => {
    const node = target && drawing!.nodes.get(target)
    return node && node.getClientRects().length > 0 && <Frame key={`${kind}${trailOf(target)}`} node={node} kind={kind} label={text} />
  }
  const boxes = drawing ? [...walk(drawing.root)].filter((e) => e.custom || e.filled) : []
  const node = el && drawing?.nodes.get(el)
  const problems = [...(drawing?.error ? [`Linha ${placeOf(path, drawing.error.start).line}: ${drawing.error.message}`] : []), ...(drawing?.warnings ?? [])]

  return (
    <div
      className="screen-view"
      onKeyDown={(e) => e.key === 'Escape' && setSelected(null)}
    >
      <div className="screen-bar">
        <button
          className="size"
          title="Tamanho da tela"
          onClick={(e) => openMenu(e, SIZES.map(([name, x, y], i) => ({ label: name, key: `${x} × ${y}`, run: () => setSize(i) })))}
        >
          <Monitor size={14} /> {label} <span className="count">{width} × {height}</span> <ChevronDown size={13} />
        </button>
        <span className="dir" title={drawing?.panel ? `A escala vem de ${drawing.panel.path}` : undefined}>
          {drawing?.panel ? `Escala de ${basename(drawing.panel.path).replace(/\.asset$/, '')}` : ready ? 'Sem PanelSettings: 1 unidade = 1 pixel' : ''}
        </span>
        <button className="icon" aria-pressed={reveal} title="Mostrar também o que está escondido" aria-label="Mostrar também o que está escondido" onClick={() => setReveal(!reveal)}><Eye size={15} /></button>
        <button
          className="icon"
          title={`Fundo ${GROUNDS[ground]}`}
          aria-label="Trocar o fundo"
          onClick={() => setGround(({ dark: 'light', light: 'grid', grid: 'dark' } as const)[ground])}
        >
          <SunMedium size={15} />
        </button>
        <button className="icon" aria-pressed={zoom === null} title={`${zoom === null ? 'Ajustada ao espaço. Clique para ver no tamanho real' : `${Math.round((scale * w * 100) / width)}%. Clique para ajustar ao espaço`} (Ctrl+roda aproxima)`} aria-label="Ajustar ao espaço" onClick={() => setZoom(zoom === null ? width / w : null)}><Maximize size={15} /></button>
      </div>
      {problems.length > 0 && (
        <button
          className="banner screen-problem"
          title={problems.join('\n')}
          onClick={() => drawing?.error && go(path, drawing.error.start)}
        >
          <CircleAlert size={14} /> <span className="label">{problems[0]}</span>
          {problems.length > 1 && <span className="count">mais {problems.length - 1}</span>}
        </button>
      )}
      <div className="screen-area">
      <div ref={view} className="screen-space" data-fit={zoom === null || undefined}>
        <div className="screen-frame" data-ground={ground} data-ready={ready || undefined} style={{ width: w * scale || 0, height: h * scale || 0 }}>
          <div
            ref={host}
            className="screen-host"
            style={{ width: w, height: h, transform: `scale(${scale || 1})` }}
            onPointerMove={(e) => {
              const target = under(e)
              setHovered(target && trailOf(target))
            }}
            onPointerLeave={() => setHovered(null)}
            onWheel={() => requestAnimationFrame(() => setScrolled((n) => n + 1))}
            onClick={(e) => {
              const target = under(e as unknown as PointerEvent)
              if (target) select(target)
            }}
          />
          {ready && (
            <div className="frames">
              {boxes.map((e) => frame(e, `${e.custom ? 'custom' : 'filled'} ${e.children.length ? '' : 'empty-box'}`))}
              {marked.map((trail) => frame(atTrail(drawing.root, trail), 'marked'))}
              {el && frame(el, 'selected', nameOf(el))}
              {hovered !== null && hovered !== selected && drawing && ((e) => frame(e, 'hovered', e && (e.custom ? `${nameOf(e)} · desenhado em C#` : nameOf(e))))(atTrail(drawing.root, hovered))}
            </div>
          )}
        </div>
      </div>
      {/* Por cima da tela, para não a empurrar no meio de um clique. */}
      {marked.length > 0 ? (
        <p className="screen-note">Esta regra vale para {marked.length === 1 ? '1 elemento' : `${marked.length} elementos`} da tela.</p>
      ) : (
        el && !reveal && hidden(el) && (
          <p className="screen-note">
            Este elemento está escondido. <button onClick={() => setReveal(true)}>Mostrar escondidos</button>
          </p>
        )
      )}
      </div>
      {el?.source && (
          <Inspector
            el={el}
            size={node ? sizeOf(node) : ''}
            forced={forced}
            onState={(state) => setForced((last) => (last.has(state) ? new Set([...last].filter((s) => s !== state)) : new Set(last).add(state)))}
            onSelect={select}
            onClose={() => setSelected(null)}
            go={go}
          />
      )}
    </div>
  )
}

