import { app } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, open, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { UnityLog, UnityPanel, UnityProject } from '../shared/types'
import { filesWith } from './search'

/** O pacote que o projeto Unity recebe; o código dele está em unity/. */
const PACKAGE = 'com.pearlcode.unity'
const source = (): string => join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'unity')
const target = (root: string): string => join(root, 'Packages', PACKAGE)
const dataDir = (root: string): string => join(root, 'Library', 'PearlCode')

export const isProject = (root: string): boolean => existsSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'))

function packageVersion(dir: string): string | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version
  } catch {
    return null
  }
}

export function describe(root: string): UnityProject {
  const version = /m_EditorVersion:\s*(\S+)/.exec(readFileSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'), 'utf8'))?.[1] ?? ''
  const installed = packageVersion(target(root))
  return { version, link: !installed ? 'none' : installed === packageVersion(source()) ? 'ready' : 'outdated' }
}

/** O pacote lê daqui onde o Pearl Code está, já que a pasta de instalação pode ter sido trocada. */
export async function announce(root: string): Promise<void> {
  if (!app.isPackaged || !existsSync(target(root))) return
  await mkdir(dataDir(root), { recursive: true })
  await writeFile(join(dataDir(root), 'app.json'), JSON.stringify({ exe: process.execPath }))
}

export async function connect(root: string): Promise<void> {
  const { version } = describe(root)
  const [year, minor] = version.split('.').map(Number)
  if (year < 2021 || (year === 2021 && minor < 3))
    throw new Error(`Este projeto usa o Unity ${version}; a conexão precisa do 2021.3 ou mais novo.`)
  // Copia por cima, sem apagar: os .meta que o Unity criou precisam continuar os mesmos.
  await cp(source(), target(root), { recursive: true })
  await announce(root)
}

/** O Unity.exe da versão do projeto, nas pastas em que o Unity Hub instala. */
function editorFor(version: string): string | null {
  const places = [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Unity', 'Hub', 'Editor')]
  try {
    const custom = JSON.parse(readFileSync(join(app.getPath('appData'), 'UnityHub', 'secondaryInstallPath.json'), 'utf8'))
    if (typeof custom === 'string' && custom) places.unshift(custom)
  } catch {
    // Sem o arquivo, o Hub usa só a pasta padrão.
  }
  return places.map((place) => join(place, version, 'Editor', 'Unity.exe')).find((path) => existsSync(path)) ?? null
}

/** Abre o projeto no Unity. Se ele já estiver aberto, o próprio Unity avisa. */
export async function openEditor(root: string): Promise<void> {
  const { version } = describe(root)
  const exe = process.platform === 'win32' ? editorFor(version) : null
  if (!exe) throw new Error(`Não encontrei o Unity ${version}. Instale essa versão pelo Unity Hub, ou abra o projeto por ele.`)
  const child = spawn(exe, ['-projectPath', root], { detached: true, stdio: 'ignore' })
  await new Promise<void>((done, fail) => {
    child.once('spawn', done)
    child.once('error', fail)
  })
  child.unref()
}

// ---------------------------------------------------------------- UI Toolkit

const MAX_FONT = 30 * 1024 * 1024

/** Arquivo de fonte do jogo, para o visualizador de telas. null se não existir. */
export async function readFont(path: string): Promise<Uint8Array | null> {
  if (!/\.(ttf|otf)$/i.test(path)) throw new Error('Este arquivo não é uma fonte.')
  const size = (await stat(path).catch(() => null))?.size ?? 0
  return size && size <= MAX_FONT ? new Uint8Array(await readFile(path)) : null
}

/** Os PanelSettings do projeto, que dizem como as telas acompanham o tamanho do monitor. */
export async function panels(root: string): Promise<UnityPanel[]> {
  const assets = join(root, 'Assets')
  if (!existsSync(assets)) return []
  const paths = await filesWith(assets, 'm_Script: \\{fileID: 19101, guid: 0000000000000000e000000000000000', '*.asset')
  return Promise.all(
    paths.map(async (path) => {
      const text = await readFile(path, 'utf8')
      const number = (name: string, fallback: number): number => Number(new RegExp(`^  ${name}: (-?[\\d.]+)`, 'm').exec(text)?.[1] ?? fallback)
      const reference = /m_ReferenceResolution: \{x: ([\d.]+), y: ([\d.]+)\}/.exec(text)
      const guid = /^  themeUss: .*guid: ([0-9a-f]{32})/m.exec(text)?.[1]
      const [meta] = guid ? await filesWith(assets, `^guid: ${guid}`, '*.tss.meta') : []
      return {
        path,
        mode: number('m_ScaleMode', 0),
        scale: number('m_Scale', 1),
        reference: [Number(reference?.[1] ?? 0), Number(reference?.[2] ?? 0)] as [number, number],
        fit: number('m_ScreenMatchMode', 0),
        match: number('m_Match', 0),
        theme: meta ? meta.slice(0, -'.meta'.length) : null
      }
    })
  )
}

// ---------------------------------------------------------------- projetos C#

/** Projeto C# a que um script pertence: o do .asmdef mais próximo ou um dos dois padrões. */
async function projectOf(root: string, path: string): Promise<string | null> {
  for (let dir = dirname(path); dir.startsWith(root + sep); dir = dirname(dir)) {
    const asmdef = (await readdir(dir).catch(() => [])).find((name) => name.endsWith('.asmdef'))
    if (asmdef) return `${JSON.parse((await readFile(join(dir, asmdef), 'utf8')).replace(/^\uFEFF/, '')).name}.csproj`
  }
  const [top, ...rest] = relative(root, path).split(sep)
  if (top !== 'Assets') return null
  return rest.slice(0, -1).includes('Editor') ? 'Assembly-CSharp-Editor.csproj' : 'Assembly-CSharp.csproj'
}

/**
 * O Unity só inclui um script novo no projeto C# quando a janela dele volta ao foco. Até lá o editor não
 * teria sugestões, então a inclusão é feita já; depois o Unity refaz o arquivo do jeito dele.
 */
export async function scriptMoved(root: string, from: string | null, to: string | null): Promise<void> {
  for (const [path, add] of [[from, false], [to, true]] as const) {
    if (!path || !/\.cs$/i.test(path)) continue
    const name = await projectOf(root, path).catch(() => null)
    if (!name || !existsSync(join(root, name))) continue
    const project = join(root, name)
    const text = await readFile(project, 'utf8')
    const item = `    <Compile Include="${relative(root, path).replace(/&/g, '&amp;')}" />\r\n`
    const without = text.replace(item, '')
    const next = add ? without.replace(/ {4}<Compile Include=/, (first) => item + first) : without
    if (next !== text) await writeFile(project, next)
  }
}

// ---------------------------------------------------------------- console

const FRAME = /\(at (.+?):(\d+)\)/g
const FIRST_READ = 512 * 1024

/** Primeiro trecho da pilha que é código do projeto, e não do Unity. */
function placeOf(root: string, raw: { file?: string; line?: number; column?: number; stack?: string }): UnityLog['at'] {
  const candidates = raw.file
    ? [[raw.file, raw.line, raw.column] as const]
    : [...(raw.stack ?? '').matchAll(FRAME)].map((m) => [m[1], Number(m[2]), 1] as const)
  for (const [file, line, col] of candidates) {
    const path = join(root, file)
    if (/^(Assets|Packages)[\\/]/.test(file) && path.startsWith(root + sep) && existsSync(path))
      return { path, line: line || 1, col: col || 1 }
  }
  return null
}

/** Acompanha o arquivo em que o pacote escreve o console do Unity. */
export class UnityConsole {
  private timer: NodeJS.Timeout | null = null
  private offset = 0
  private rest = ''
  private reading = false

  constructor(private onLogs: (logs: UnityLog[]) => void) {}

  start(root: string): void {
    this.stop()
    const path = join(dataDir(root), 'console.jsonl')
    // Uma consulta simples é mais confiável que observar: o arquivo e a pasta podem nem existir ainda.
    const timer = setInterval(() => void this.read(root, path, () => this.timer === timer), 400)
    this.timer = timer
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.offset = 0
    this.rest = ''
  }

  private async read(root: string, path: string, current: () => boolean): Promise<void> {
    if (this.reading) return
    this.reading = true
    try {
      const size = (await stat(path).catch(() => null))?.size ?? 0
      if (!current() || size === this.offset) return
      // O pacote recomeça o arquivo quando ele cresce demais.
      if (size < this.offset) {
        this.offset = 0
        this.rest = ''
      }
      const from = this.offset || Math.max(0, size - FIRST_READ)
      const file = await open(path)
      const buffer = Buffer.alloc(size - from)
      const { bytesRead } = await file.read(buffer, 0, buffer.length, from).finally(() => file.close())
      if (!current()) return
      this.offset = from + bytesRead
      // latin1 preserva os bytes: uma letra acentuada pode ter sido cortada ao meio entre duas leituras.
      const lines = (this.rest + buffer.toString('latin1', 0, bytesRead)).split('\n')
      this.rest = lines.pop()!
      const logs = lines.flatMap((line): UnityLog[] => {
        try {
          const raw = JSON.parse(Buffer.from(line, 'latin1').toString())
          return [{ type: raw.type, message: raw.message ?? '', stack: raw.stack ?? '', compile: !!raw.file, at: placeOf(root, raw) }]
        } catch {
          return [] // Começo de linha cortado na primeira leitura.
        }
      })
      if (logs.length) this.onLogs(logs)
    } catch {
      // O Unity pode estar recriando o arquivo; a próxima consulta tenta de novo.
    } finally {
      this.reading = false
    }
  }
}
