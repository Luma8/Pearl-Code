import { existsSync, watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, sep } from 'node:path'
import type { DirEntry, Encoding, FileContent, FsChange, WriteResult } from '../shared/types'
import { decode, encode } from './encoding'

const MAX_FILE_SIZE = 50 * 1024 * 1024
const IMAGES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
}
const HIDDEN = new Set(['.git', '.DS_Store', 'Thumbs.db'])
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** O que o Unity gera na raiz do projeto e ninguém edita à mão. */
const UNITY_ROOT = /^(Library|Temp|Logs|obj|UserSettings)$|\.(csproj|sln|slnx)$/i

/** Com `unityRoot`, esconde os arquivos que o Unity cria sozinho. */
export async function readDir(path: string, unityRoot: string | null): Promise<DirEntry[]> {
  const isRoot = unityRoot !== null && relative(unityRoot, path) === ''
  const entries = await readdir(path, { withFileTypes: true })
  const result = await Promise.all(
    entries
      .filter((entry) => !HIDDEN.has(entry.name))
      .filter((entry) => !unityRoot || !(entry.name.endsWith('.meta') || (isRoot && UNITY_ROOT.test(entry.name))))
      .map(async (entry) => {
        const full = join(path, entry.name)
        let dir = entry.isDirectory()
        if (entry.isSymbolicLink()) {
          dir = await stat(full).then(
            (s) => s.isDirectory(),
            () => false
          )
        }
        return { name: entry.name, path: full, dir }
      })
  )
  return result.sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name))
}

export async function readContent(path: string): Promise<FileContent> {
  const info = await stat(path)
  if (info.isDirectory()) throw new Error('Isto é uma pasta, não um arquivo.')
  if (info.size > MAX_FILE_SIZE) throw new Error('O arquivo passa de 50 MB, o limite do editor.')
  const buffer = await readFile(path)
  const mime = IMAGES[extname(path).toLowerCase()]
  if (mime) return { kind: 'image', dataUrl: `data:${mime};base64,${buffer.toString('base64')}`, size: info.size }
  const decoded = decode(buffer)
  if (!decoded) return { kind: 'binary', size: info.size }
  return { kind: 'text', ...decoded, mtime: info.mtimeMs, size: info.size }
}

export async function mtime(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function writeContent(
  path: string,
  text: string,
  encoding: Encoding,
  expectedMtime: number | null
): Promise<WriteResult> {
  if (expectedMtime !== null) {
    const current = await mtime(path)
    if (current !== null && current !== expectedMtime) return { status: 'conflict' }
  }
  const encoded = encode(text, encoding)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, encoded.buffer)
  return { status: 'ok', mtime: (await stat(path)).mtimeMs, encoding: encoded.encoding }
}

export async function create(path: string, dir: boolean): Promise<void> {
  if ((await mtime(path)) !== null) throw new Error('Já existe um item com esse nome.')
  await mkdir(dir ? path : dirname(path), { recursive: true })
  if (!dir) await writeFile(path, '', { flag: 'wx' })
}

export async function move(from: string, to: string): Promise<void> {
  // No Windows, mudar só maiúsculas/minúsculas aponta para o mesmo arquivo.
  if (from.toLowerCase() !== to.toLowerCase() && (await mtime(to)) !== null)
    throw new Error('Já existe um item com esse nome no destino.')
  if (to.startsWith(from + sep)) throw new Error('Não dá para mover uma pasta para dentro dela mesma.')
  await rename(from, to)
}

/**
 * No Unity, cada arquivo tem um .meta com a identidade dele. Sem o .meta do lado, as cenas perdem
 * a ligação com o script, então os dois andam sempre juntos.
 */
export async function moveWithMeta(from: string, to: string): Promise<void> {
  await move(from, to)
  if (existsSync(`${from}.meta`) && !existsSync(`${to}.meta`)) await rename(`${from}.meta`, `${to}.meta`)
}

/** Observa a pasta inteira e entrega as mudanças agrupadas. */
export function watchFolder(root: string, unity: boolean, notify: (change: FsChange) => void): () => void {
  let pending = new Map<string, 'rename' | 'change'>()
  let git = false
  let overflow = false
  let timer: NodeJS.Timeout | null = null
  let watcher: FSWatcher | null = null

  const flush = (): void => {
    timer = null
    const changes = overflow
      ? []
      : [...pending].map(([path, event]) => ({
          path,
          type: !existsSync(path) ? ('deleted' as const) : event === 'rename' ? ('created' as const) : ('changed' as const)
        }))
    notify({ changes, overflow, git })
    pending = new Map()
    git = overflow = false
  }

  try {
    watcher = watch(root, { recursive: true }, (event, name) => {
      if (!name) overflow = true
      else {
        const parts = name.split(/[\\/]/)
        // O Unity mexe nestas pastas o tempo todo, e nada delas aparece no editor.
        if (unity && /^(Library|Temp|Logs|obj)$/i.test(parts[0])) return
        const modules = parts.indexOf('node_modules')
        if (parts[0] === '.git') {
          if (name.endsWith('.lock') || !/^(HEAD|index|refs|packed-refs|FETCH_HEAD)$/.test(parts[1] ?? '')) return
          git = true
        } else if (modules !== -1 && parts.length - modules > 2) return
        else if (pending.size < 500) {
          const path = join(root, name)
          if (pending.get(path) !== 'rename') pending.set(path, event)
        }
        else overflow = true
      }
      timer ??= setTimeout(flush, 200)
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    // Unidades de rede podem não aceitar observação; o editor segue sem atualização automática.
  }
  return () => {
    if (timer) clearTimeout(timer)
    watcher?.close()
  }
}
