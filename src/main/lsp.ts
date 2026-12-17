import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { LanguageServerId, LspMessage } from '../shared/types'
import { exe, packageFile, platform } from './binaries'
import * as csharp from './csharp'
import * as roblox from './roblox'

// O empacotador descarta arquivos .d.ts, e o TypeScript precisa dos seus: no app instalado ele fica à parte.
const typescriptDir = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, 'typescript')
    : join(dirname(packageFile(`@typescript/typescript-${platform}/package.json`)), 'lib')

const servers: Record<LanguageServerId, () => { command: string; args: string[]; env?: Record<string, string> }> = {
  typescript: () => ({
    command: join(typescriptDir(), exe('tsc')),
    args: ['--lsp', '--stdio']
  }),
  // O Pyright é feito em JavaScript: roda no próprio Electron, em modo Node.
  python: () => ({
    command: process.execPath,
    args: [packageFile('pyright/langserver.index.js'), '--stdio'],
    env: { ELECTRON_RUN_AS_NODE: '1' }
  }),
  luau: roblox.languageServer,
  csharp: csharp.languageServer
}

const SEPARATOR = '\r\n\r\n'

/** Servidores de linguagem de uma janela. As mensagens passam direto; quem as entende é a interface. */
export class LanguageServers {
  private running = new Map<number, ChildProcess>()
  private nextId = 1

  constructor(
    private onMessage: (id: number, message: LspMessage) => void,
    private onExit: (id: number) => void
  ) {}

  start(server: LanguageServerId, root: string | null): Promise<number> {
    if (!Object.hasOwn(servers, server)) throw new Error('Servidor de linguagem desconhecido.')
    const { command, args, env } = servers[server]()
    const child = spawn(command, args, {
      cwd: root ?? homedir(),
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true
    })
    const id = this.nextId++
    this.read(id, child)
    child.stdin!.on('error', () => {})
    return new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('spawn', () => {
        this.running.set(id, child)
        resolve(id)
      })
      child.once('exit', () => {
        if (this.running.delete(id)) this.onExit(id)
      })
    })
  }

  private read(id: number, child: ChildProcess): void {
    let chunks: Buffer[] = []
    let size = 0
    let needed = 0
    child.stdout!.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
      size += chunk.length
      // Junta os pedaços só quando a mensagem está completa: respostas grandes chegam em muitos.
      if (size < needed) return
      let buffer = Buffer.concat(chunks)
      for (;;) {
        const head = buffer.indexOf(SEPARATOR)
        if (head === -1) break
        const length = Number(/Content-Length: *(\d+)/i.exec(buffer.toString('ascii', 0, head))?.[1])
        const start = head + SEPARATOR.length
        needed = start + length
        if (buffer.length < needed) break
        const message = buffer.toString('utf8', start, needed)
        buffer = buffer.subarray(needed)
        needed = 0
        if (this.running.has(id)) this.onMessage(id, JSON.parse(message))
      }
      chunks = [buffer]
      size = buffer.length
    })
  }

  send(id: number, message: LspMessage): void {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }))
    const stdin = this.running.get(id)?.stdin
    stdin?.write(`Content-Length: ${body.length}${SEPARATOR}`)
    stdin?.write(body)
  }

  stop(id: number): void {
    const child = this.running.get(id)
    this.running.delete(id)
    child?.kill()
  }

  stopAll(): void {
    for (const id of [...this.running.keys()]) this.stop(id)
  }
}
