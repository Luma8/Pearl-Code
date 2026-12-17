import { useEffect, useMemo, useRef, useState } from 'react'
import { paletteCommands } from '../commands'
import { focusEditor, getEditor, openFile } from '../editor'
import { fuzzy } from '../fuzzy'
import { projectSymbols, type ProjectSymbol } from '../lsp'
import { attempt, basename, get, joinPath, relative, set, type Palette, type PickItem } from '../store'
import { workspaceFiles } from '../workspace'
import { FileIcon } from './FileIcon'
import { Glider } from './motion'

interface Item {
  label: string
  detail?: string
  hint?: string
  icon?: string
  hits: number[]
  swatch?: PickItem['swatch']
  preview?: () => void
  /** `aside`: abrir na outra divisão. */
  run: (aside: boolean) => void
}

const LIMIT = 80

function Highlighted({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>
  const marked = new Set(hits)
  return <>{[...text].map((char, i) => (marked.has(i) ? <b key={i}>{char}</b> : char))}</>
}

/** Ordena pela qualidade da combinação; com texto vazio mantém a ordem original. */
function rank<T>(items: T[], query: string, text: (item: T) => string): { item: T; hits: number[] }[] {
  if (!query) return items.slice(0, LIMIT).map((item) => ({ item, hits: [] }))
  return items
    .flatMap((item) => {
      const match = fuzzy(query, text(item))
      return match ? [{ item, ...match }] : []
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, LIMIT)
}

function fileItems(files: string[], query: string): Item[] {
  const { root, tabs } = get()
  const [, name, line, col] = /^(.*?)(?::(\d+)(?::(\d+))?)?$/.exec(query)!
  const open = (path: string, aside: boolean) =>
    attempt(() => openFile(path, { aside, at: line ? { line: Number(line), col: Number(col ?? 1) } : undefined }))
  const item = (rel: string, path: string, hits: number[]): Item => {
    const start = rel.length - basename(rel).length
    return {
      label: basename(rel),
      detail: rel.slice(0, Math.max(0, start - 1)),
      icon: rel,
      hits: hits.filter((h) => h >= start).map((h) => h - start),
      run: (aside) => open(path, aside)
    }
  }
  // Sem texto digitado, os arquivos já abertos vêm primeiro.
  if (!name) {
    const opened = tabs.filter((t) => t.path && !t.diff).map((t) => t.path!)
    const prefix = root ? joinPath(root, '') : ''
    const rels = opened.map((p) => (prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p))
    const rest = files.filter((f) => !rels.includes(f)).slice(0, LIMIT)
    return [...rels.map((rel, i) => item(rel, opened[i], [])), ...rest.map((rel) => item(rel, joinPath(root!, rel), []))]
  }
  return rank(files, name.replace(/\s+/g, ''), (f) => f).map(({ item: rel, hits }) => item(rel, joinPath(root!, rel), hits))
}

export function PaletteBox({ palette }: { palette: Palette }) {
  const [text, setText] = useState(palette.kind === 'quick' ? palette.text : '')
  const [files, setFiles] = useState<string[] | null>(null)
  const [symbols, setSymbols] = useState<ProjectSymbol[] | null>(null)
  const [index, setIndex] = useState((palette.kind === 'pick' && palette.selected) || 0)
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef(document.activeElement as HTMLElement | null)
  const commandList = useMemo(() => (palette.kind === 'quick' ? paletteCommands() : []), [palette])

  useEffect(() => {
    if (palette.kind !== 'quick' || !get().root) return setFiles([])
    workspaceFiles().then(setFiles, () => setFiles([]))
  }, [palette])

  const mode = palette.kind === 'pick' ? 'pick' : text.startsWith('>') ? 'command' : text.startsWith(':') ? 'line' : text.startsWith('#') ? 'symbol' : 'file'

  useEffect(() => {
    const query = text.slice(1).trim()
    if (mode !== 'symbol' || !query) return setSymbols(null)
    let current = true
    const timer = setTimeout(() => void projectSymbols(query).then((found) => current && setSymbols(found)), 120)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [mode, text])

  const items = useMemo<Item[]>(() => {
    if (palette.kind === 'pick') {
      const result: Item[] = rank(palette.items, text.trim(), (i) => i.label).map(({ item, hits }) => ({ ...item, hits }))
      const typed = text.trim()
      if (palette.create && typed && !palette.items.some((i) => i.label === typed))
        result.push({ label: palette.create.label(typed), hits: [], run: () => palette.create!.run(typed) })
      return result
    }
    if (mode === 'command')
      return rank(commandList, text.slice(1).trim(), (c) => c.title).map(({ item, hits }) => ({
        label: item.title,
        hint: item.key,
        hits,
        run: () => attempt(item.run)
      }))
    if (mode === 'symbol')
      return rank(symbols ?? [], text.slice(1).trim(), (s) => s.name).map(({ item, hits }) => ({
        label: item.name,
        detail: [item.container, relative(item.path)].filter(Boolean).join(' · '),
        icon: item.path,
        hits,
        run: (aside) => attempt(() => openFile(item.path, { aside, at: item }))
      }))
    if (mode === 'line') {
      const model = getEditor().getModel()
      const [line, col = 1] = text.slice(1).split(/[:,]/).map(Number)
      if (!model) return []
      if (!line) return []
      const target = { lineNumber: Math.min(line, model.getLineCount()), column: col || 1 }
      return [
        {
          label: `Ir para a linha ${target.lineNumber}`,
          hits: [],
          run: () => {
            getEditor().setPosition(target)
            getEditor().revealPositionInCenter(target)
            focusEditor()
          }
        }
      ]
    }
    return fileItems(files ?? [], text.trim())
  }, [palette, mode, text, files, symbols, commandList])

  const typed = useRef(text)
  useEffect(() => {
    if (typed.current !== text) setIndex(0)
    typed.current = text
  }, [text])
  useEffect(() => items[index]?.preview?.(), [items, index])
  // Também vale quando outra paleta toma o lugar desta.
  useEffect(() => () => void (palette.kind === 'pick' && palette.onClose?.()), [palette])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const close = (refocus: boolean) => {
    set({ palette: null })
    if (refocus) restore.current?.focus()
  }
  const choose = (item?: Item, aside = false) => {
    if (!item) return
    close(true)
    item.run(aside)
  }

  const empty =
    mode === 'line'
      ? getEditor().getModel()
        ? `Digite um número de 1 a ${getEditor().getModel()!.getLineCount()}.`
        : 'Abra um arquivo para ir até uma linha.'
      : mode === 'symbol'
        ? !Object.keys(get().languageServers).length
          ? 'Abra um arquivo TypeScript, JavaScript ou Python para buscar símbolos no projeto.'
          : text.length < 2
            ? 'Digite o nome de uma função, classe ou variável.'
            : symbols
              ? 'Nenhum símbolo encontrado.'
              : 'Buscando…'
      : mode === 'file' && !get().root
        ? 'Abra uma pasta para buscar arquivos, ou digite > para ver os comandos.'
        : files === null
          ? 'Lendo a lista de arquivos…'
          : 'Nada encontrado.'

  return (
    <div className="palette-backdrop" data-preview={items.some((i) => i.preview) || undefined} onMouseDown={(e) => e.target === e.currentTarget && close(true)}>
      <div className="palette" role="dialog" aria-label="Paleta">
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items.length ? `palette-${index}` : undefined}
          spellCheck={false}
          value={text}
          placeholder={palette.kind === 'pick' ? palette.placeholder : 'Nome do arquivo, # símbolos, > comandos, : linha'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            const move = (step: number) => setIndex((i) => (items.length ? (i + step + items.length) % items.length : 0))
            if (e.key === 'ArrowDown') move(1)
            else if (e.key === 'ArrowUp') move(-1)
            else if (e.key === 'Enter') choose(items[index], e.ctrlKey || e.metaKey)
            else if (e.key === 'Escape') close(true)
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        />
        {items.length ? (
          <div ref={list} className="palette-list">
            <Glider />
          <ul id="palette-list" role="listbox">
            {items.map((item, i) => (
              <li key={i} id={`palette-${i}`} role="option" aria-selected={i === index} onMouseMove={() => setIndex(i)} onClick={(e) => choose(item, e.ctrlKey || e.metaKey)}>
                {item.swatch && (
                  <span className="swatch" aria-hidden="true" style={{ background: item.swatch.bg }}>
                    {item.swatch.colors.map((color, n) => <i key={n} style={{ background: color }} />)}
                  </span>
                )}
                {item.icon && <FileIcon name={basename(item.icon)} />}
                <span className="label"><Highlighted text={item.label} hits={item.hits} /></span>
                {item.detail && <span className="dir">{item.detail}</span>}
                {item.hint && <kbd>{item.hint}</kbd>}
              </li>
            ))}
          </ul>
          </div>
        ) : (
          <p className="note">{empty}</p>
        )}
      </div>
    </div>
  )
}
