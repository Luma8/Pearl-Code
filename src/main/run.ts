import { spawn } from 'node:child_process'

/** Executa um programa até o fim e devolve a saída; se falhar, o erro traz o que ele escreveu. */
export function run(command: string, args: string[], options: { cwd?: string; input?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, windowsHide: true })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk) => out.push(chunk))
    child.stderr.on('data', (chunk) => err.push(chunk))
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve(Buffer.concat(out).toString())
        : reject(new Error(Buffer.concat(err).toString().trim() || `${command} falhou (${code})`))
    )
    child.stdin.on('error', () => {})
    child.stdin.end(options.input ?? '')
  })
}
