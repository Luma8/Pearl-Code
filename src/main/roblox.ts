import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { exe } from './binaries'
import { run } from './run'

/** Programas que vêm com o editor (ver scripts/ferramentas.mjs). */
function tool(name: string): string {
  const path = join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'tools', exe(name))
  if (!existsSync(path)) throw new Error(`O ${name} não está disponível nesta instalação do Pearl Code.`)
  return path
}

const dataDir = (): string => join(app.getPath('userData'), 'roblox')

// ---------------------------------------------------------------- API do Roblox

const SOURCE = 'https://luau-lsp.pages.dev'
const DATA = [
  ['globalTypes.d.luau', `${SOURCE}/type-definitions/globalTypes.PluginSecurity.d.luau`],
  ['api-docs.json', `${SOURCE}/api-docs/en-us.json`]
] as const
const WEEK = 7 * 24 * 60 * 60 * 1000

async function download(name: string, url: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`${url} respondeu ${response.status}`)
  const body = Buffer.from(await response.arrayBuffer())
  // Grava à parte e troca no fim: uma queda no meio não estraga a cópia boa.
  const temp = join(dataDir(), `${name}.${process.pid}.tmp`)
  await writeFile(temp, body)
  await rename(temp, join(dataDir(), name))
}

let updating: Promise<void> | null = null

/** Garante os tipos e a documentação da API. O Roblox muda toda semana, então a cópia também se renova. */
export async function prepareApi(): Promise<void> {
  await mkdir(dataDir(), { recursive: true })
  const ages = await Promise.all(DATA.map(([name]) => stat(join(dataDir(), name)).then((s) => Date.now() - s.mtimeMs, () => Infinity)))
  if (ages.every((age) => age < WEEK)) return
  updating ??= Promise.all(DATA.map(([name, url]) => download(name, url)))
    .then(() => {})
    .finally(() => (updating = null))
  // Com uma cópia antiga dá para começar já; a nova vale na próxima vez.
  if (ages.every((age) => age !== Infinity)) return void updating.catch(() => {})
  await updating.catch(() => {
    throw new Error('Não foi possível baixar a API do Roblox. Verifique a internet e use "Reiniciar inteligência de código".')
  })
}

export const languageServer = (): { command: string; args: string[] } => ({
  command: tool('luau-lsp'),
  args: ['lsp', '--stdio', `--definitions:@roblox=${join(dataDir(), DATA[0][0])}`, `--docs=${join(dataDir(), DATA[1][0])}`]
})

// ---------------------------------------------------------------- projeto

/** Nome do arquivo de projeto do Rojo na raiz da pasta, se houver. */
export async function projectFile(root: string): Promise<string | null> {
  const names = (await readdir(root).catch(() => [])).filter((name) => name.endsWith('.project.json')).sort()
  return names.includes('default.project.json') ? 'default.project.json' : (names[0] ?? null)
}

/**
 * Gera o mapa que liga arquivos a instâncias do jogo, para o editor entender `game.ReplicatedStorage...`.
 * Fica fora do projeto, para não criar um arquivo que a pessoa não pediu.
 */
export async function sourcemap(root: string): Promise<string | null> {
  const project = await projectFile(root)
  if (!project) return null
  const id = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16)
  const output = join(dataDir(), 'mapas', `${id}.json`)
  await mkdir(dirname(output), { recursive: true })
  await run(tool('rojo'), ['sourcemap', project, '--include-non-scripts', '--output', output, '--color', 'never'], { cwd: root })
  return output
}

export async function createProject(dir: string): Promise<void> {
  if ((await readdir(dir)).length) throw new Error('Escolha uma pasta vazia para o projeto novo.')
  const git = await run('git', ['--version'], { cwd: homedir() }).then(() => true, () => false)
  await run(tool('rojo'), ['init', dir, '--kind', 'place', '--color', 'never', ...(git ? [] : ['--skip-git'])], { cwd: dirname(dir) })
}

export const installPlugin = async (): Promise<void> => void (await run(tool('rojo'), ['plugin', 'install', '--color', 'never']))

const STYLE_FILES = ['stylua.toml', '.stylua.toml', '.editorconfig']

/** Formata com o StyLua. O recuo do editor só vale quando o projeto não define o próprio estilo. */
export async function format(root: string | null, path: string, text: string, tabSize: number, spaces: boolean): Promise<string> {
  const styled = root !== null && STYLE_FILES.some((name) => existsSync(join(root, name)))
  const indent = styled ? [] : ['--indent-type', spaces ? 'Spaces' : 'Tabs', '--indent-width', String(tabSize)]
  const syntax = /\.luau$/i.test(path) ? 'Luau' : 'All'
  try {
    return await run(tool('stylua'), [...indent, '--syntax', syntax, '--search-parent-directories', '--stdin-filepath', path, '-'], {
      cwd: root ?? dirname(path),
      input: text
    })
  } catch (error) {
    throw new Error(`Não deu para formatar ${basename(path)}: ${(error as Error).message.split('\n')[0]}`)
  }
}

// ---------------------------------------------------------------- sincronização com o Studio

/** O servidor do Rojo de uma janela; o plugin no Roblox Studio se conecta a ele. */
export class RojoServer {
  private child: ChildProcess | null = null

  constructor(private onStop: (error: string | null) => void) {}

  async start(root: string): Promise<string> {
    const project = await projectFile(root)
    if (!project) throw new Error('Esta pasta não tem um projeto do Rojo (default.project.json).')
    this.stop()
    const child = spawn(tool('rojo'), ['serve', project, '--color', 'never'], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    this.child = child
    let output = ''
    let errors = ''
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('O Rojo demorou demais para responder.'))
      }, 20_000)
      child.stdout.on('data', (chunk) => {
        output += chunk
        const address = /Address:\s+(\S+)/.exec(output)?.[1]
        const port = /Port:\s+(\d+)/.exec(output)?.[1]
        if (!address || !port) return
        clearTimeout(timer)
        resolve(`${address}:${port}`)
      })
      child.stderr.on('data', (chunk) => (errors = (errors + chunk).slice(-2000)))
      child.once('error', reject)
      child.once('exit', () => {
        clearTimeout(timer)
        const message = errors.trim() || 'O Rojo parou sozinho.'
        reject(new Error(message))
        if (this.child !== child) return
        this.child = null
        this.onStop(message)
      })
    })
  }

  stop(): void {
    const { child } = this
    this.child = null
    child?.kill()
  }
}
