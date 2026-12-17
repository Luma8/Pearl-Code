// Baixa para tools/ os programas que vão junto com o instalador, nas versões fixadas em ferramentas.json.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const { incluidas } = JSON.parse(readFileSync(join(root, 'ferramentas.json'), 'utf8'))
const tools = join(root, 'tools')

if (process.platform !== 'win32' || process.arch !== 'x64') {
  console.warn('As ferramentas de Roblox só estão prontas para Windows 64 bits; o resto do editor funciona sem elas.')
  process.exit(0)
}
mkdirSync(tools, { recursive: true })
for (const { exe, url, sha256 } of incluidas) {
  const stamp = join(tools, `${exe}.sha256`)
  if (existsSync(join(tools, exe)) && existsSync(stamp) && readFileSync(stamp, 'utf8') === sha256) continue
  console.log(`Baixando ${url}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} respondeu ${response.status}`)
  const body = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(body).digest('hex')
  if (actual !== sha256) throw new Error(`${exe}: o arquivo baixado não é o esperado (${actual})`)
  const temp = mkdtempSync(join(tmpdir(), 'pearl-ferramenta-'))
  try {
    writeFileSync(join(temp, 'a.zip'), body)
    // O tar do Windows abre .zip; o do Git Bash, não.
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', 'a.zip', exe], { cwd: temp })
    copyFileSync(join(temp, exe), join(tools, exe))
    writeFileSync(stamp, sha256)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
