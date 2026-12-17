import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { csharp as pinned } from '../../ferramentas.json'
import { run } from './run'

// O servidor de C# da Microsoft tem 67 MB, então só é baixado por quem abre um projeto C#.

export const DOWNLOAD_SIZE = '67 MB'
const baseDir = (): string => join(app.getPath('userData'), 'csharp')
const serverDir = (): string => join(baseDir(), pinned.version)
const serverExe = (): string => join(serverDir(), 'Microsoft.CodeAnalysis.LanguageServer.exe')

export const isInstalled = (): boolean => existsSync(serverExe())

export async function checkSdk(): Promise<void> {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('O suporte a C# só está pronto para Windows 64 bits.')
  // Fora da pasta do projeto: um global.json poderia esconder os SDKs instalados.
  const sdks = await run('dotnet', ['--list-sdks'], { cwd: homedir() }).catch(() => '')
  if (!sdks.split('\n').some((line) => Number.parseInt(line) >= 10))
    throw new Error('Falta o .NET SDK 10 ou mais novo. Instale em dotnet.microsoft.com e reabra o Pearl Code.')
}

async function download(): Promise<void> {
  const response = await fetch(pinned.url)
  if (!response.ok) throw new Error(`Não foi possível baixar o suporte a C# (${response.status}).`)
  const body = Buffer.from(await response.arrayBuffer())
  if (createHash('sha256').update(body).digest('hex') !== pinned.sha256)
    throw new Error('O arquivo baixado para C# não é o esperado e foi descartado.')
  await mkdir(baseDir(), { recursive: true })
  const temp = await mkdtemp(join(baseDir(), 'baixando-'))
  try {
    await writeFile(join(temp, 'a.zip'), body)
    await run(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-xf', 'a.zip', 'tools'], { cwd: temp })
    await rename(join(temp, 'tools', 'net10.0', 'win-x64'), serverDir())
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}

let installing: Promise<void> | null = null
export const install = (): Promise<void> => (installing ??= download().finally(() => (installing = null)))

export const languageServer = (): { command: string; args: string[] } => ({
  command: serverExe(),
  args: ['--stdio', '--autoLoadProjects', '--logLevel', 'Warning', '--telemetryLevel', 'off', '--extensionLogDirectory', join(baseDir(), 'logs')]
})
