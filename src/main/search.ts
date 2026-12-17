import { spawn, type ChildProcess } from 'node:child_process'
import { join, normalize } from 'node:path'
import { createInterface } from 'node:readline'
import type { SearchOptions, SearchResult } from '../shared/types'
import { exe, packageFile, platform } from './binaries'

const MAX_MATCHES = 5000
const MAX_FILES = 200_000
const rgPath = packageFile(`@vscode/ripgrep-${platform}/bin/${exe('rg')}`)

const BASE = ['--no-config', '--hidden', '--no-require-git', '--glob', '!**/.git', '--glob', '!**/node_modules']

const globs = (value: string, prefix: string): string[] =>
  value
    .split(',')
    .map((part) => part.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, ''))
    .filter(Boolean)
    .flatMap((part) => {
      const pattern = part.includes('/') ? part : `**/${part}`
      // Aceita tanto arquivo quanto pasta: "src" cobre tudo que está dentro dela.
      return ['--glob', prefix + pattern, '--glob', `${prefix}${pattern}/**`]
    })

/** Arquivos internos do Unity, para projetos sem .gitignore. */
const UNITY = ['!*.meta', '!/Library', '!/Temp', '!/Logs', '!/obj'].flatMap((glob) => ['--glob', glob])
const base = (unity: boolean): string[] => (unity ? [...BASE, ...UNITY] : BASE)

export function listFiles(root: string, unity: boolean): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(rgPath, [...base(unity), '--files'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    })
    const files: string[] = []
    createInterface({ input: child.stdout })
      .on('line', (line) => {
        if (files.length < MAX_FILES) files.push(line)
        else child.kill()
      })
      .on('close', () => resolve(files.sort()))
    child.on('error', reject)
  })
}

/** Caminhos dos arquivos que contêm a expressão. */
export function filesWith(root: string, pattern: string, glob: string): Promise<string[]> {
  return new Promise((resolve) => {
    const args = ['--no-config', '--no-ignore', '--files-with-matches', '--max-filesize', '1M', '--glob', glob, '-e', pattern, '--', '.']
    const child = spawn(rgPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const files: string[] = []
    createInterface({ input: child.stdout })
      .on('line', (line) => files.push(join(root, line)))
      .on('close', () => resolve(files.sort()))
    child.on('error', () => resolve([]))
  })
}

interface RgText {
  text?: string
  bytes?: string
}
const toBuffer = (value: RgText): Buffer =>
  value.text !== undefined ? Buffer.from(value.text) : Buffer.from(value.bytes ?? '', 'base64')

export function search(root: string, unity: boolean, options: SearchOptions): { child: ChildProcess; result: Promise<SearchResult> } {
  const args = [...base(unity), '--json', '--crlf', '--max-filesize', '5M']
  args.push(options.caseSensitive ? '--case-sensitive' : '--ignore-case')
  if (options.wholeWord) args.push('--word-regexp')
  if (!options.regex) args.push('--fixed-strings')
  args.push(...globs(options.include, ''), ...globs(options.exclude, '!'))
  args.push('-e', options.query, '--', '.')

  const child = spawn(rgPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const result = new Promise<SearchResult>((resolve, reject) => {
    const files: SearchResult['files'] = []
    let total = 0
    let truncated = false
    let stderr = ''
    child.stderr.on('data', (data) => (stderr += data))
    child.on('error', reject)

    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      if (truncated) return
      let event
      try {
        event = JSON.parse(line)
      } catch {
        return // Última linha cortada quando a busca é cancelada.
      }
      if (event.type === 'begin') {
        const rel = normalize(toBuffer(event.data.path).toString())
        files.push({ path: join(root, rel), rel, matches: [] })
      } else if (event.type === 'match') {
        const bytes = toBuffer(event.data.lines)
        const text = bytes.toString().replace(/\r?\n$/, '')
        const indent = text.length - text.trimStart().length
        for (const sub of event.data.submatches) {
          // O ripgrep conta bytes; o editor conta caracteres.
          const start = bytes.toString('utf8', 0, sub.start).length
          const end = start + bytes.toString('utf8', sub.start, sub.end).length
          const from = Math.max(Math.min(indent, start), start - 40)
          const preview = text.slice(from, from + 240)
          files.at(-1)!.matches.push({
            line: event.data.line_number,
            col: start + 1,
            endCol: Math.min(end, text.length) + 1,
            preview,
            hlStart: start - from,
            hlEnd: Math.min(end - from, preview.length)
          })
          if (++total >= MAX_MATCHES) {
            truncated = true
            child.kill()
            return
          }
        }
      }
    })

    // O readline pode terminar depois do processo; espera os dois antes de responder.
    const drained = new Promise<void>((done) => lines.on('close', done))
    child.on('close', async (code, signal) => {
      await drained
      const cancelled = signal !== null && !truncated
      if (code === 2 && total === 0 && stderr) {
        const invalid = options.regex && /regex/i.test(stderr)
        reject(new Error(invalid ? 'Expressão regular inválida.' : stderr.trim()))
      } else resolve({ files: files.filter((f) => f.matches.length), total, truncated, cancelled })
    })
  })
  return { child, result }
}
