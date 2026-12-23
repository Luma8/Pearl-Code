// Marcas do Git na margem: o que foi incluído, alterado ou apagado desde a última versão aceita.
import { openModel } from '../editor'
import { monaco } from '../monaco'
import { attempt, call, get, notify, useStore } from '../store'
import { acceptHunk, relOf, undoInModel } from './actions'
import { diffLines, linesOf, type Hunk } from './hunks'

type Code = monaco.editor.IStandaloneCodeEditor
interface Marked {
  model: monaco.editor.ITextModel
  base: string | null
  hunks: Hunk[]
  decorations: string[]
  timer?: ReturnType<typeof setTimeout>
}

const marked = new Map<string, Marked>()

const kindOf = (h: Hunk): 'added' | 'deleted' | 'modified' => (!h.oldCount ? 'added' : !h.newCount ? 'deleted' : 'modified')
const COLORS = { added: '--c-green', modified: '--c-blue', deleted: '--c-red' }

function draw(entry: Marked): void {
  const { model, base } = entry
  if (model.isDisposed()) return
  entry.hunks = base === null ? [] : diffLines(linesOf(base), model.getLinesContent())
  const css = getComputedStyle(document.documentElement)
  entry.decorations = model.deltaDecorations(
    entry.decorations,
    entry.hunks.map((h) => {
      const kind = kindOf(h)
      // Linhas apagadas não existem mais: a marca fica na divisa entre as vizinhas.
      const first = kind === 'deleted' ? Math.max(1, h.newStart) : h.newStart + 1
      const last = kind === 'deleted' ? first : h.newStart + h.newCount
      return {
        range: new monaco.Range(first, 1, last, 1),
        options: {
          isWholeLine: true,
          linesDecorationsClassName: `git-mark git-${kind}${kind === 'deleted' && !h.newStart ? ' git-top' : ''}`,
          overviewRuler: { color: css.getPropertyValue(COLORS[kind]).trim() || '#888', position: monaco.editor.OverviewRulerLane.Left }
        }
      }
    })
  )
}

/** Busca no Git a versão de comparação dos arquivos à vista. */
async function refresh(): Promise<void> {
  const { groups, tabs, git } = get()
  for (const id of marked.keys()) if (openModel(id) !== marked.get(id)!.model) marked.delete(id)
  const seen = new Set(groups.flatMap((g) => g.activeId ?? []))
  await Promise.all(
    tabs
      .filter((t) => seen.has(t.id) && t.kind === 'text' && t.path)
      .map(async (tab) => {
        const model = openModel(tab.id)
        if (!model) return
        let entry = marked.get(tab.id)
        if (!entry) {
          entry = { model, base: null, hunks: [], decorations: [] }
          marked.set(tab.id, entry)
          const mine = entry
          model.onDidChangeContent(() => {
            clearTimeout(mine.timer)
            mine.timer = setTimeout(() => draw(mine), 120)
          })
        }
        const rel = git && relOf(tab.path!)
        entry.base = rel ? await call('git:base', rel).catch(() => null) : null
        draw(entry)
      })
  )
}

export function connectMarks(): void {
  useStore.subscribe((s, previous) => {
    if (s.git !== previous.git || s.groups !== previous.groups) void refresh()
    if (s.settings['workbench.theme'] !== previous.settings['workbench.theme']) setTimeout(() => marked.forEach(draw), 600)
  })
}

const entryOf = (code: Code): Marked | undefined => [...marked.values()].find((e) => e.model === code.getModel())

// ---------------------------------------------------------------- como era antes

let closePeek: (() => void) | null = null

function button(label: string, title: string, run: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.textContent = label
  el.title = title
  el.onclick = run
  return el
}

/** Abre, embaixo do trecho, o texto que havia ali. */
function peek(code: Code, entry: Marked, hunk: Hunk): void {
  closePeek?.()
  const { model } = entry
  const before = entry.base!
  const old = linesOf(before).slice(hunk.oldStart, hunk.oldStart + hunk.oldCount)
  const lineHeight = code.getOption(monaco.editor.EditorOption.lineHeight)
  const index = entry.hunks.indexOf(hunk)

  const box = document.createElement('div')
  box.className = 'git-peek'
  const bar = document.createElement('header')
  const title = document.createElement('strong')
  title.textContent = old.length ? 'Antes era assim' : hunk.newCount === 1 ? 'Linha nova' : `${hunk.newCount} linhas novas`
  const count = document.createElement('span')
  count.textContent = `${index + 1} de ${entry.hunks.length}`
  bar.append(
    title,
    count,
    button('Desfazer', 'Volta este trecho ao que era. Ctrl+Z recupera.', () =>
      attempt(() => {
        undoInModel(model, before, hunk)
        close()
        code.focus()
      })
    ),
    button('Aceitar', 'Prepara só este trecho para o commit', () =>
      attempt(async () => {
        const path = get().tabs.find((t) => openModel(t.id) === model)?.path
        const rel = path && relOf(path)
        close()
        if (rel) await acceptHunk({ path, rel, before, after: model.getValue() }, hunk)
      })
    ),
    button('Fechar', 'Fechar (Esc)', () => {
      close()
      code.focus()
    })
  )
  box.append(bar)
  if (old.length) {
    const pre = document.createElement('pre')
    pre.style.fontFamily = code.getOption(monaco.editor.EditorOption.fontFamily)
    pre.style.fontSize = `${code.getOption(monaco.editor.EditorOption.fontSize)}px`
    pre.style.lineHeight = `${lineHeight}px`
    pre.textContent = old.join('\n')
    void monaco.editor.colorize(old.join('\n'), model.getLanguageId(), { tabSize: model.getOptions().tabSize }).then((html) => (pre.innerHTML = html))
    box.append(pre)
  }
  // Os botões não podem mandar o clique para o editor, que moveria o cursor.
  box.onmousedown = (e) => e.stopPropagation()

  const place = (): void => {
    const { contentLeft, width, verticalScrollbarWidth, minimap } = code.getLayoutInfo()
    // A faixa vermelha fica fora do texto, para o código antigo alinhar com o atual.
    box.style.left = `${contentLeft - 3}px`
    box.style.width = `${width - contentLeft + 3 - verticalScrollbarWidth - minimap.minimapWidth}px`
  }
  const height = 34 + (old.length ? Math.min(old.length, 12) * lineHeight + 10 : 0)
  box.style.height = `${height}px`
  const widget: monaco.editor.IOverlayWidget = { getId: () => 'pearl.git-peek', getDomNode: () => box, getPosition: () => null }
  let zone = ''
  const listeners: monaco.IDisposable[] = []
  const close = (): void => {
    if (closePeek !== close) return
    closePeek = null
    listeners.forEach((l) => l.dispose())
    code.removeOverlayWidget(widget)
    code.changeViewZones((zones) => zones.removeZone(zone))
  }
  code.addOverlayWidget(widget)
  code.changeViewZones((zones) => {
    zone = zones.addZone({
      afterLineNumber: hunk.newStart + hunk.newCount,
      heightInPx: height,
      domNode: document.createElement('div'),
      onDomNodeTop: (top) => (box.style.top = `${top}px`)
    })
  })
  place()
  listeners.push(
    code.onDidLayoutChange(place),
    code.onDidChangeModel(close),
    code.onDidChangeModelContent(close),
    code.onDidDispose(() => (closePeek = null)),
    code.onKeyDown((e) => e.keyCode === monaco.KeyCode.Escape && close())
  )
  box.onkeydown = (e) => {
    if (e.key !== 'Escape') return
    close()
    code.focus()
  }
  closePeek = close
}

/** Clicar na marca mostra como era; clicar de novo fecha. */
export function attachMarks(code: Code): void {
  let open: Hunk | null = null
  code.onMouseDown(({ target, event }) => {
    if (target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS || !target.position) return
    // Só a faixa da marca: ao lado dela fica a seta que recolhe o bloco.
    const x = event.browserEvent.clientX - code.getDomNode()!.getBoundingClientRect().left - code.getLayoutInfo().decorationsLeft
    if (x > 10) return
    const entry = entryOf(code)
    const line = target.position.lineNumber
    const hunk = entry?.hunks.find((h) => (h.newCount ? line > h.newStart && line <= h.newStart + h.newCount : line === Math.max(1, h.newStart)))
    if (!entry || !hunk) return
    event.preventDefault()
    if (closePeek && open === hunk) return closePeek()
    open = hunk
    peek(code, entry, hunk)
  })
}

/** Vai para a próxima mudança do arquivo, ou para a anterior, e mostra como era. */
export function goToChange(code: Code, step: 1 | -1): void {
  const entry = entryOf(code)
  if (!entry?.hunks.length) return notify('Nenhuma mudança neste arquivo.')
  const line = code.getPosition()!.lineNumber
  const lineOf = (h: Hunk): number => Math.min(h.newStart + 1, entry.model.getLineCount())
  const { hunks } = entry
  const next = step > 0 ? (hunks.find((h) => lineOf(h) > line) ?? hunks[0]) : (hunks.findLast((h) => lineOf(h) < line) ?? hunks.at(-1)!)
  code.setPosition({ lineNumber: lineOf(next), column: 1 })
  code.revealLineInCenter(lineOf(next))
  code.focus()
  peek(code, entry, next)
}
