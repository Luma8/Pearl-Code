import { homedir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import { app } from 'electron'
import { spawn, type IPty } from 'node-pty'

let nextId = 1

export class Terminals {
  private ptys = new Map<number, IPty>()

  constructor(
    private onData: (id: number, data: string) => void,
    private onExit: (id: number, code: number) => void
  ) {}

  /** Abre um terminal com o shell da pessoa, ou com um programa no lugar dele (como o Claude Code). */
  create(cwd: string | null, shell: string, cols: number, rows: number, program?: { file: string; args: string[]; title: string }): { id: number; title: string } {
    const file = program?.file ?? (shell || (process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash'))
    const env = { ...process.env, TERM_PROGRAM: 'Pearl Code', COLORTERM: 'truecolor' } as Record<string, string>
    delete env.ELECTRON_RUN_AS_NODE
    delete env.NoDefaultCurrentDirectoryInExePath
    delete env.ELECTRON_RENDERER_URL
    // O comando "pearl" já funciona aqui, mesmo que o app tenha aberto antes de o instalador mexer no PATH.
    if (app.isPackaged) {
      const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'
      const bin = join(process.resourcesPath, 'bin')
      const parts = (env[key] ?? '').split(delimiter).filter(Boolean)
      if (!parts.some((part) => part.toLowerCase().replace(/\\+$/, '') === bin.toLowerCase())) env[key] = [...parts, bin].join(delimiter)
    }
    const pty = spawn(file, program?.args ?? [], { name: 'xterm-256color', cwd: cwd ?? homedir(), cols, rows, env })
    const id = nextId++
    this.ptys.set(id, pty)

    // Agrupa a saída para não inundar o canal em comandos muito verbosos.
    let buffer = ''
    let timer: NodeJS.Timeout | null = null
    const flush = (): void => {
      timer = null
      this.onData(id, buffer)
      buffer = ''
    }
    pty.onData((data) => {
      buffer += data
      timer ??= setTimeout(flush, 6)
    })
    pty.onExit(({ exitCode }) => {
      if (timer) {
        clearTimeout(timer)
        flush()
      }
      if (this.ptys.delete(id)) this.onExit(id, exitCode)
    })
    return { id, title: program?.title ?? basename(file).replace(/\.exe$/i, '') }
  }

  write(id: number, data: string): void {
    this.ptys.get(id)?.write(data)
  }

  resize(id: number, cols: number, rows: number): void {
    if (cols > 1 && rows > 0) this.ptys.get(id)?.resize(cols, rows)
  }

  kill(id: number): void {
    const pty = this.ptys.get(id)
    this.ptys.delete(id)
    pty?.kill()
  }

  killAll(): void {
    for (const id of [...this.ptys.keys()]) this.kill(id)
  }
}
