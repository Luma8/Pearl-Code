/** Lê os arquivos de uma tela: UXML, USS, imagens e fontes, com o que está aberto e ainda não foi salvo. */
import type { UnityPanel } from '../../../shared/types'
import { openText } from '../editor'
import { monaco } from '../monaco'
import { pathOf } from '../models'
import { call, canonical, dirname, get } from '../store'
import { isSheet, loadSheets, references, type Sources } from './screen'
import type { Assets } from './paint'

const MAX_SCREENS = 300

const texts = new Map<string, string | null>()
const resources = new Map<string, string | null>()
let listing: Promise<string[]> | null = null
let panels: Promise<UnityPanel[]> | null = null

// ---------------------------------------------------------------- mudanças

const listeners = new Set<(paths: string[] | null) => void>()
/** Avisa quando algum arquivo muda, no disco ou no editor. null: podem ter mudado todos. */
export function onFilesChanged(listener: (paths: string[] | null) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const announce = (paths: string[] | null): void => listeners.forEach((listener) => listener(paths))

function forget(path: string): void {
  texts.delete(path)
  resources.delete(path)
}

export function watchScreenFiles(): void {
  window.pearl.on('fs:changed', ({ changes, overflow }) => {
    if (overflow) {
      texts.clear()
      resources.clear()
    }
    changes.forEach(({ path }) => forget(canonical(path)))
    if (overflow || changes.some((c) => c.type !== 'changed')) listing = null
    if (overflow || changes.some((c) => /\.(asset|tss)(\.meta)?$/i.test(c.path))) panels = null
    announce(overflow ? null : changes.map((c) => canonical(c.path)))
  })
  const follow = (model: monaco.editor.ITextModel): void => {
    const { scheme, path } = model.uri
    if (scheme !== 'file' || !/\.(uxml|uss|tss)$/i.test(path)) return
    const file = pathOf(model.uri)
    // O que está aberto vale mais que o disco; ao fechar, volta a valer o disco.
    model.onDidChangeContent(() => announce([file]))
    model.onWillDispose(() => {
      forget(file)
      setTimeout(() => announce([file]))
    })
    announce([file])
  }
  monaco.editor.getModels().forEach(follow)
  monaco.editor.onDidCreateModel(follow)
}

// ---------------------------------------------------------------- endereços

/** Pasta do projeto Unity a que o arquivo pertence, mesmo com outra pasta aberta. */
function projectOf(path: string): string | null {
  const { root, unity } = get()
  if (unity && root && path.startsWith(root)) return root
  const index = path.search(/[\\/]Assets[\\/]/)
  return index < 0 ? root : path.slice(0, index)
}

const join = (base: string, rest: string): string => {
  const parts = base.split(/[\\/]/)
  for (const part of rest.split(/[\\/]/)) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return canonical(parts.join(base.includes('\\') ? '\\' : '/'))
}

function decodePath(url: string): string {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}

/** Caminho de um arquivo de Resources pelo nome, sem extensão, como o Unity procura. */
const resourcePaths = new Map<string, string>()

export function resolve(url: string, from: string): string | null {
  if (url.startsWith('resource:')) return resourcePaths.get(url.slice(9).toLowerCase()) ?? null
  const path = decodePath(url.replace(/^project:\/\/database/, '').replace(/[?#].*$/, ''))
  if (!path || /^[a-z][a-z-]+:/i.test(path)) return null
  if (!path.startsWith('/')) return join(dirname(from), path)
  const project = projectOf(from)
  return project && join(project, path)
}

/** Todos os arquivos da pasta aberta, com caminho completo. */
export function projectFiles(): Promise<string[]> {
  const { root } = get()
  if (!root) return Promise.resolve([])
  listing ??= call('fs:listFiles').then((rels) => {
    const paths = rels.map((rel) => join(root, rel))
    resourcePaths.clear()
    for (const path of paths) {
      const found = /[\\/]Resources[\\/](.+)\.(png|jpe?g|ttf|otf|uss|tss|uxml)$/i.exec(path)
      if (found) resourcePaths.set(found[1].replace(/\\/g, '/').toLowerCase(), path)
    }
    return paths
  })
  return listing
}

// ---------------------------------------------------------------- leitura

export const sources: Sources = { text: (path) => openText(path) ?? texts.get(path) ?? null, resolve }

/** Lê o arquivo e tudo o que ele usa. Devolve os caminhos envolvidos, encontrados ou não. */
export async function loadText(path: string, seen = new Set<string>()): Promise<Set<string>> {
  if (seen.has(path)) return seen
  seen.add(path)
  if (openText(path) === undefined && !texts.has(path)) {
    const file = await call('fs:read', path).catch(() => null)
    texts.set(path, file?.kind === 'text' ? file.text : null)
  }
  const text = sources.text(path)
  if (text === null) return seen
  const urls = references(path, text)
  if (urls.some((url) => url.startsWith('resource:'))) await projectFiles()
  await Promise.all(urls.map((url) => resolve(url, path)).map((target) => target && loadText(target, seen)))
  return seen
}

let families = 0
async function loadFont(path: string): Promise<string | null> {
  // Uma fonte convertida pelo Unity (.asset) costuma ficar ao lado do arquivo original.
  const plain = path.replace(/\.(asset|ttf|otf)$/i, '').replace(/ SDF$/i, '')
  for (const candidate of /\.asset$/i.test(path) ? [`${plain}.ttf`, `${plain}.otf`] : [path]) {
    const bytes = await call('unity:font', candidate).catch(() => null)
    if (!bytes) continue
    const family = `pearl-tela-${++families}`
    try {
      document.fonts.add(await new FontFace(family, bytes as Uint8Array<ArrayBuffer>).load())
      return family
    } catch {
      return null // Formato que o navegador não abre.
    }
  }
  return null
}

async function loadImage(path: string): Promise<string | null> {
  const file = await call('fs:read', path).catch(() => null)
  return file?.kind === 'image' ? (file.dataUrl ?? null) : null
}

export async function loadAssets(wanted: { kind: 'font' | 'image'; url: string; from: string }[]): Promise<string[]> {
  if (wanted.some(({ url }) => url.startsWith('resource:'))) await projectFiles()
  const missing: string[] = []
  await Promise.all(
    wanted.map(async ({ kind, url, from }) => {
      const path = resolve(url, from)
      if (path && !resources.has(path)) resources.set(path, await (kind === 'font' ? loadFont(path) : loadImage(path)))
      if (!path || !resources.get(path)) missing.push(url)
    })
  )
  return missing
}

const asset = (url: string, from: string): string | null => {
  const path = resolve(url, from)
  return (path && resources.get(path)) || null
}
export const assets: Assets = { font: asset, image: asset }

/** O PanelSettings mais próximo do arquivo: é provável que seja o dessa tela. */
export async function panelFor(path: string): Promise<UnityPanel | null> {
  panels ??= call('unity:panels').catch(() => [])
  const parts = path.split(/[\\/]/)
  const shared = (panel: UnityPanel): number => {
    const other = canonical(panel.path).split(/[\\/]/)
    const index = other.findIndex((part, i) => part !== parts[i])
    return index < 0 ? other.length : index
  }
  return (await panels).toSorted((a, b) => shared(b) - shared(a))[0] ?? null
}

// ---------------------------------------------------------------- projeto

/** Telas do projeto já lidas, com os arquivos que cada uma usa. */
export async function projectScreens(): Promise<{ path: string; uses: Set<string> }[]> {
  const paths = (await projectFiles()).filter((path) => /\.uxml$/i.test(path)).slice(0, MAX_SCREENS)
  return Promise.all(paths.map(async (path) => ({ path, uses: await loadText(path) })))
}

/** Folhas de estilo que valem para um arquivo: as dele e as que elas importam. */
export async function sheetsFor(path: string): Promise<string[]> {
  const all = await loadText(path)
  if (isSheet(path)) return loadSheets(path, sources).flatMap((s) => s.path ?? [])
  const { theme = null } = (await panelFor(path)) ?? {}
  if (theme) await loadText(canonical(theme), all)
  return [...all].filter(isSheet)
}
