import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Onde os instaladores do Claude Code costumam pôr o comando, caso o PATH do app esteja desatualizado. */
const usual = (): string[] =>
  process.platform === 'win32'
    ? [join(homedir(), '.local', 'bin', 'claude.exe'), join(process.env.APPDATA ?? '', 'npm', 'claude.cmd')]
    : [join(homedir(), '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude']

/** O comando claude instalado na máquina, ou null. O Pearl Code nunca instala nem baixa o Claude Code. */
export function findClaude(): Promise<string | null> {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which'
  return new Promise((done) =>
    execFile(finder, ['claude'], { timeout: 5000, windowsHide: true }, (_error, out) => {
      // No Windows o npm instala também um "claude" sem extensão, que é para o Git Bash.
      const found = String(out ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && (process.platform !== 'win32' || /\.(exe|cmd|bat)$/i.test(line)))
      done(found[0] ?? usual().find((path) => existsSync(path)) ?? null)
    })
  )
}

/** Como o terminal executa o comando: arquivos .cmd precisam passar pelo cmd.exe. */
export function launchOf(path: string): { file: string; args: string[] } {
  return /\.(cmd|bat)$/i.test(path) ? { file: 'cmd.exe', args: ['/d', '/c', path] } : { file: path, args: [] }
}
