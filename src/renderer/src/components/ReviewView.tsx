import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CheckCheck, ChevronRight, FileInput, GitCompare, RotateCcw, Undo2 } from 'lucide-react'
import type { GitChange } from '../../../shared/types'
import { run } from '../commands'
import { openFile, openText, save } from '../editor'
import { languageOf, monaco } from '../monaco'
import { acceptHunk, redoLast, relOf, undoHunk, useLastUndo, type Versions } from '../review/actions'
import { blocksOf, diffLines, linesOf, type Hunk } from '../review/hunks'
import { attempt, basename, call, canonical, get, shownTheme, useStore } from '../store'
import { gitDiscard, gitStage } from '../workspace'
import { FileIcon } from './FileIcon'

/** Largura a partir da qual cabem o antes e o depois lado a lado. */
const WIDE = 760
const MAX_CARDS = 60
const MAX_LINES = 200
const MAX_COLORED = 400_000

type Loaded = (Versions & { error?: undefined }) | { error: string }

async function load(change: GitChange): Promise<Loaded> {
  const { rel, status } = change
  const path = canonical(change.path)
  if (status === 'C') return { error: 'Este arquivo está em conflito. Abra e escolha o que fica.' }
  const before = status === 'U' ? '' : await call('git:base', rel)
  if (before === null) return { error: 'Não é um arquivo de texto, então não dá para comparar por trechos.' }
  if (status === 'D') return { path, rel, before, after: '' }
  const open = openText(path)
  if (open !== undefined) return { path, rel, before, after: open }
  const file = await call('fs:read', path)
  return file.kind === 'text' ? { path, rel, before, after: file.text } : { error: 'Não é um arquivo de texto, então não dá para comparar por trechos.' }
}

/** Linhas coloridas como no editor, em HTML já escapado pelo Monaco. */
function useColors(text: string, path: string): string[] | null {
  const theme = useStore(shownTheme)
  const [lines, setLines] = useState<string[] | null>(null)
  useEffect(() => {
    let live = true
    setLines(null)
    if (text && text.length < MAX_COLORED)
      void monaco.editor
        .colorize(text, languageOf(path), { tabSize: 4 })
        .then((html) => live && setLines(html.split(/<br\/?>/)))
        .catch(() => {})
    return () => {
      live = false
    }
  }, [text, path, theme])
  return lines
}

interface Side {
  lines: string[]
  colors: string[] | null
}

function Line({ side, index, kind }: { side: Side; index: number | null; kind?: 'old' | 'new' }) {
  if (index === null) return <><i className="r-num" /><code className="r-none" /></>
  const html = side.colors?.[index]
  return (
    <>
      <i className="r-num" data-kind={kind}>{index + 1}</i>
      {html ? <code data-kind={kind} dangerouslySetInnerHTML={{ __html: html }} /> : <code data-kind={kind}>{side.lines[index]}</code>}
    </>
  )
}

const span = (start: number, count: number): number[] => Array.from({ length: count }, (_, i) => start + i)

function HunkRows({ hunk, before, after, wide, busy, onAccept, onUndo }: { hunk: Hunk; before: Side; after: Side; wide: boolean; busy: boolean; onAccept?: () => void; onUndo?: () => void }) {
  const [all, setAll] = useState(false)
  const max = all ? Infinity : MAX_LINES
  const old = span(hunk.oldStart, Math.min(hunk.oldCount, max))
  const fresh = span(hunk.newStart, Math.min(hunk.newCount, max))
  const hidden = hunk.oldCount + hunk.newCount - old.length - fresh.length
  return (
    <div className="r-hunk">
      <div className="r-rows">
        {wide
          ? span(0, Math.max(old.length, fresh.length)).map((i) => (
              <Fragment key={i}>
                <Line side={before} index={old[i] ?? null} kind="old" />
                <Line side={after} index={fresh[i] ?? null} kind="new" />
              </Fragment>
            ))
          : (
              <>
                {old.map((i) => <Line key={`a${i}`} side={before} index={i} kind="old" />)}
                {fresh.map((i) => <Line key={`b${i}`} side={after} index={i} kind="new" />)}
              </>
            )}
      </div>
      {hidden > 0 && <button className="r-more" onClick={() => setAll(true)}>Mostrar mais {hidden} linhas</button>}
      {onAccept && (
        <div className="r-actions">
          <button disabled={busy} title="Volta este trecho ao que era" onClick={onUndo}><Undo2 size={13} /> Desfazer</button>
          <button disabled={busy} title="Prepara só este trecho para o commit" onClick={onAccept}><Check size={13} /> Aceitar</button>
        </div>
      )}
    </div>
  )
}

function Body({ versions, whole, wide }: { versions: Versions; whole: boolean; wide: boolean }) {
  const { path } = versions
  const [busy, setBusy] = useState(false)
  const before: Side = { lines: useMemo(() => linesOf(versions.before), [versions.before]), colors: useColors(versions.before, path) }
  const after: Side = { lines: useMemo(() => linesOf(versions.after), [versions.after]), colors: useColors(versions.after, path) }
  const hunks = useMemo(() => diffLines(before.lines, after.lines), [before.lines, after.lines])
  // Um arquivo novo ou apagado só tem um lado.
  const sided = wide && !whole
  const act = (action: () => Promise<void>) => () =>
    attempt(async () => {
      setBusy(true)
      await action().finally(() => setBusy(false))
    })

  if (!hunks.length) return <p className="note">Só mudaram os fins de linha ou as permissões do arquivo.</p>
  return (
    <div className="r-body" data-wide={sided || undefined}>
      {blocksOf(hunks, after.lines.length).map((block, i) => {
        let at = block.from
        const context = (to: number, shift: number) => {
          const rows = span(at, to - at)
          return rows.length > 0 && (
            <div className="r-rows">
              {rows.map((line) => (
                <Fragment key={line}>
                  {sided && <Line side={before} index={line + shift} />}
                  <Line side={after} index={line} />
                </Fragment>
              ))}
            </div>
          )
        }
        const last = block.hunks.at(-1)!
        return (
          <section key={`${block.from}:${i}`} className="r-block">
            {block.hunks.map((h) => {
              const lead = context(h.newStart, h.oldStart - h.newStart)
              at = h.newStart + h.newCount
              return (
                <Fragment key={`${h.oldStart}:${h.newStart}`}>
                  {lead}
                  <HunkRows
                    hunk={h}
                    before={before}
                    after={after}
                    wide={sided}
                    busy={busy}
                    onAccept={whole ? undefined : act(() => acceptHunk(versions, h))}
                    onUndo={whole ? undefined : act(() => undoHunk(versions, h))}
                  />
                </Fragment>
              )
            })}
            {context(block.to, last.oldStart + last.oldCount - last.newStart - last.newCount)}
          </section>
        )
      })}
    </div>
  )
}

/** Aceitar um arquivo é aceitar o que está à vista, inclusive o que falta salvar. */
async function acceptFiles(changes: GitChange[]): Promise<void> {
  const paths = new Set(changes.map((c) => canonical(c.path)))
  for (const tab of get().tabs.filter((t) => t.dirty && t.path && paths.has(t.path))) if (!(await save(tab.id))) return
  await gitStage(changes)
}

const LABEL: Record<string, string> = { U: 'novo', A: 'novo', D: 'apagado', C: 'em conflito', R: 'renomeado' }

function Card({ change, wide }: { change: GitChange; wide: boolean }) {
  const git = useStore((s) => s.git)
  const card = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  // Os .meta do Unity quase nunca interessam na revisão.
  const [open, setOpen] = useState(!/\.meta$/i.test(change.rel))
  const [data, setData] = useState<Loaded | null>(null)

  // Com muitos arquivos, só lê o que está perto de aparecer.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: '600px' })
    observer.observe(card.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!near || !open) return
    let live = true
    load(change)
      .catch((error: Error): Loaded => ({ error: error.message }))
      .then((next) => live && setData((now) => (now?.error === undefined && now && next.error === undefined && now.before === next.before && now.after === next.after ? now : next)))
    return () => {
      live = false
    }
  }, [near, open, git, change.rel, change.status])

  const whole = ['U', 'D', 'A'].includes(change.status)
  const dir = change.rel.includes('/') ? change.rel.replace(/\/[^/]*$/, '') : ''
  return (
    <article ref={card} className="r-card" data-git={change.status} aria-label={change.rel}>
      <header>
        <button className="r-title" aria-expanded={open} title={change.rel} onClick={() => setOpen(!open)}>
          <ChevronRight size={14} className="chevron" />
          <FileIcon name={change.rel} />
          <span className="label">{basename(change.rel)}</span>
          <span className="dir">{dir}</span>
        </button>
        {LABEL[change.status] && <span className="mark">{LABEL[change.status]}</span>}
        {change.status !== 'D' && <button title="Abrir arquivo" aria-label={`Abrir ${change.rel}`} onClick={() => attempt(() => openFile(change.path))}><FileInput size={14} /></button>}
        <button title="Desfazer tudo neste arquivo" aria-label={`Desfazer ${change.rel}`} onClick={() => attempt(() => gitDiscard([change]))}><Undo2 size={14} /></button>
        {change.status !== 'C' && <button title="Aceitar tudo neste arquivo" aria-label={`Aceitar ${change.rel}`} onClick={() => attempt(() => acceptFiles([change]))}><Check size={15} /></button>}
      </header>
      {open && !data && <p className="note">Comparando…</p>}
      {open && data?.error !== undefined && <p className="note">{data.error}</p>}
      {open && data && data.error === undefined && <Body versions={data} whole={whole} wide={wide} />}
    </article>
  )
}

/** Tudo o que mudou desde a última versão aceita, em uma página só. */
export function ReviewView() {
  const { git, gitBusy, root } = useStore()
  const last = useLastUndo((s) => s.last)
  const page = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(true)
  const [shown, setShown] = useState(MAX_CARDS)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= WIDE))
    observer.observe(page.current!)
    return () => observer.disconnect()
  }, [])

  const changes = git?.changes ?? []
  const accepted = git?.staged.length ?? 0
  const files = (n: number) => `${n} ${n === 1 ? 'arquivo' : 'arquivos'}`
  return (
    <div ref={page} className="review">
      <div className="r-bar">
        <span className="label">{changes.length ? `${files(changes.length)} para revisar` : 'Nada para revisar'}{accepted > 0 && `, ${accepted} no próximo commit`}</span>
        {last && relOf(last.path) && <button title={`Recupera o último trecho desfeito, em ${basename(last.path)}`} onClick={() => attempt(redoLast)}><RotateCcw size={13} /> Voltar atrás</button>}
        {accepted > 0 && <button onClick={() => run('view.git')}>Ir para o commit</button>}
        {changes.length > 0 && (
          <button className="primary" disabled={!!gitBusy} onClick={() => attempt(() => acceptFiles(changes.filter((c) => c.status !== 'C')))}><CheckCheck size={14} /> Aceitar tudo</button>
        )}
      </div>
      <div className="r-list">
        {!changes.length && (
          <div className="empty center">
            <GitCompare size={30} strokeWidth={1.4} />
            <p>
              {!git
                ? root ? 'Esta pasta ainda não é um repositório Git, então não há versão anterior para comparar.' : 'Abra uma pasta para revisar as mudanças.'
                : 'O que você ou o Claude mudarem nos arquivos aparece aqui, trecho por trecho.'}
            </p>
            {!git && root && <button className="primary" onClick={() => run('git.init')}>Criar repositório</button>}
          </div>
        )}
        {changes.slice(0, shown).map((change) => <Card key={change.rel} change={change} wide={wide} />)}
        {changes.length > shown && <button className="r-more" onClick={() => setShown(shown + MAX_CARDS)}>Mostrar mais {files(changes.length - shown)}</button>}
      </div>
    </div>
  )
}
