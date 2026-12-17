// Roblox (Luau, Rojo, StyLua) e C#, no app de verdade.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
const packaged = process.env.PEARL_EXE
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-linguagens-')))
const profile = join(base, 'perfil')
const game = join(base, 'jogo')
const loja = join(base, 'loja')
/** Pasta com o servidor de C# já extraído. Sem ela, o teste baixa os 67 MB como uma pessoa faria. */
const csharpCache = process.env.PEARL_CSHARP
const { csharp } = JSON.parse(readFileSync(join(appDir, 'ferramentas.json'), 'utf8'))
const PORT = 34990

let app
let page
let dialogs = []
const errors = []

const answer = async (response, filePath) => {
  await app.evaluate(
    ({ dialog }, [response, filePath]) => {
      globalThis.asked ??= []
      dialog.showMessageBox = async (_win, options) => (globalThis.asked.push(`${options.message}\n${options.detail}`), { response })
      dialog.showOpenDialog = async () => ({ canceled: !filePath, filePaths: [filePath] })
    },
    [response, filePath]
  )
}
const asked = async () => (dialogs = await app.evaluate(() => globalThis.asked ?? []))
const shot = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
const status = () => page.locator('.statusbar')
const until = async (check, message, ms = 10_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(message)
}
async function quickOpen(text) {
  await page.keyboard.press('Control+p')
  await page.locator('.palette input').fill(text)
  await page.locator('.palette li[aria-selected="true"] .label').waitFor()
  await page.keyboard.press('Enter')
  await page.locator('.tab[aria-selected="true"]', { hasText: text.split('/').at(-1) }).waitFor()
}
async function command(text) {
  await page.keyboard.press('Control+Shift+P')
  await page.locator('.palette input').fill('>' + text)
  await page.locator('.palette li').first().waitFor()
  await page.keyboard.press('Enter')
}
const suggestions = () => page.locator('.suggest-widget.visible .monaco-list-row').allInnerTexts()
const suggests = async (name) => {
  // O servidor pode ainda estar carregando: pede de novo até ele responder.
  await until(async () => {
    if ((await suggestions()).some((s) => s.includes(name))) return true
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+Space')
    await new Promise((r) => setTimeout(r, 700))
    return false
  }, `deveria sugerir ${name}`, 45_000)
}
const problems = async () => Number(await page.locator('.tools .badge.alert').innerText({ timeout: 300 }).catch(() => 0))
const replaceAll = async (text) => {
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  // Colar de uma vez evita que o editor feche parênteses e aspas sozinho.
  await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), text)
  await page.keyboard.press('Control+v')
  await until(async () => (await page.locator('.code-host[data-shown] .view-line').count()) > 1, 'deveria colar o texto')
}

before(async () => {
  mkdirSync(game)
  mkdirSync(loja)
  mkdirSync(join(profile, 'csharp'), { recursive: true })
  if (csharpCache) symlinkSync(csharpCache, join(profile, 'csharp', csharp.version), 'junction')
  writeFileSync(join(loja, 'loja.csproj'), '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>net10.0</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n  </PropertyGroup>\n</Project>\n')
  writeFileSync(join(loja, 'Pedido.cs'), 'namespace Loja;\n\npublic class Pedido\n{\n    public int Quantidade { get; set; }\n    public int Total() => Quantidade * 2;\n}\n')
  writeFileSync(join(loja, 'Program.cs'), 'using Loja;\n\nvar pedido = new Pedido();\nConsole.WriteLine(pedido.Total());\n')
  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), `--user-data-dir=${profile}`],
    timeout: 30_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: '' }
  })
  page = await app.firstWindow()
  await isolate(app)
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.waitForSelector('.welcome')
})
afterEach(async (t) => t.passed === false && (await shot('falha-ling-' + t.name.slice(0, 20).replace(/\W/g, '_'))))
after(async () => {
  if (app) {
    await answer(1)
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
})

test('cria um projeto de Roblox e reconhece a pasta', async () => {
  await answer(0, game)
  await command('Roblox: novo projeto')
  await page.locator('.tree-row', { hasText: 'default.project.json' }).waitFor()
  await status().getByText('Studio: desligado').waitFor()
  assert.ok(existsSync(join(game, 'src', 'server', 'init.server.luau')))
  // Porta própria, para não disputar com um Rojo já aberto nesta máquina.
  const file = join(game, 'default.project.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), servePort: PORT }, null, 2))
})

test('Luau: sugere a API do Roblox e aponta erros', async () => {
  await quickOpen('init.client.luau')
  await replaceAll('--!strict\nlocal Players = game:GetService("Players")\nlocal total: number = "texto"\n\nprint(total)\n')
  await until(async () => (await problems()) === 1, 'deveria haver um erro de tipo, e nenhum sobre "game"', 60_000)
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Players.LocalP')
  await suggests('LocalPlayer')
  await shot('20-luau')
  await page.keyboard.press('Escape')
  assert.ok(!existsSync(join(game, 'sourcemap.json')), 'o mapa do projeto não pode sujar a pasta')
})

test('Luau: require segue a estrutura do jogo, até em arquivo criado agora', async () => {
  writeFileSync(join(game, 'src', 'shared', 'Moedas.luau'), 'local Moedas = {}\n\nfunction Moedas.somar(a: number, b: number): number\n\treturn a + b\nend\n\nreturn Moedas\n')
  await new Promise((r) => setTimeout(r, 2000))
  await replaceAll('--!strict\nlocal Moedas = require(game.ReplicatedStorage.Shared.Moedas)\n\n')
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Moedas.')
  await suggests('somar')
  await page.keyboard.press('Escape')
  // Alterar o módulo não pode fazer o editor esquecer o tipo dele.
  const modulo = join(game, 'src', 'shared', 'Moedas.luau')
  writeFileSync(modulo, readFileSync(modulo, 'utf8').replace('return Moedas\n', 'function Moedas.zerar() end\n\nreturn Moedas\n'))
  await suggests('zerar')
  await page.keyboard.press('Escape')
  await page.keyboard.type('somar')
  await page.keyboard.press('F12')
  await page.locator('.tab[aria-selected="true"]', { hasText: 'Moedas.luau' }).waitFor()
})

test('Luau: formata com o StyLua e trata .lua como Luau', async () => {
  writeFileSync(join(game, 'src', 'shared', 'feio.lua'), 'local x=1\nif x==1 then print( x ) end\n')
  await until(async () => (await page.locator('.tree-row', { hasText: 'src' }).count()) > 0, 'árvore')
  await quickOpen('feio.lua')
  await status().getByText('Luau', { exact: false }).first().waitFor()
  await page.keyboard.press('Shift+Alt+f')
  await until(async () => /if x == 1 then/.test((await page.locator('.code-host[data-shown] .view-lines').last().innerText()).replace(/\u00a0/g, ' ')), 'deveria formatar')
  await page.keyboard.press('Control+s')
  await until(() => /^local x = 1\r?\nif x == 1 then\r?\n\s+print\(x\)\r?\nend\r?\n$/.test(readFileSync(join(game, 'src', 'shared', 'feio.lua'), 'utf8')), 'deveria salvar formatado')
})

test('Rojo: liga e desliga a sincronização com o Studio', async () => {
  await status().getByText('Studio: desligado').click()
  await status().getByText('Studio: ligado').waitFor()
  const response = await fetch(`http://localhost:${PORT}/`)
  assert.equal(response.status, 200)
  await shot('21-rojo')
  await status().getByText('Studio: ligado').click()
  await status().getByText('Studio: desligado').waitFor()
  await until(() => fetch(`http://localhost:${PORT}/`).then(() => false, () => true), 'o Rojo deveria ter parado')
})

test('C#: pergunta antes de ativar e respeita a recusa', async () => {
  await answer(1, loja)
  await command('Abrir pasta')
  await page.locator('.tree-row', { hasText: 'Program.cs' }).waitFor()
  await quickOpen('Program.cs')
  await page.getByText('C# ficou só com as cores').waitFor()
  const question = (await asked()).find((d) => d.includes('C#'))
  assert.match(question, /regras de compilação/)
  assert.equal(question.includes('67 MB'), !csharpCache)
  assert.ok(!existsSync(join(loja, 'obj')), 'nada do projeto pode rodar sem autorização')
})

test('C#: sugere, aponta erros e vai para a definição', async () => {
  await answer(0)
  await command('C#: ativar')
  await page.locator('.code-host[data-shown]').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('pedido.Quant')
  await suggests('Quantidade')
  await shot('22-csharp')
  await page.keyboard.press('Escape')
  await replaceAll('using Loja;\n\nvar pedido = new Pedido();\nint n = "texto";\nConsole.WriteLine(n + pedido.Total());\n')
  await until(async () => (await problems()) === 1, 'deveria haver só o erro de tipo', 45_000)
  await page.locator('.statusbar').getByTitle('Problemas').click()
  await page.locator('.panel').getByText('"string"').waitFor()
  await page.locator('.code-host[data-shown]').last().click()
  await replaceAll('using Loja;\n\nvar pedido = new Pedido();\npedido.Total')
  await page.keyboard.press('F12')
  await page.locator('.tab[aria-selected="true"]', { hasText: 'Pedido.cs' }).waitFor()
})

test('C#: na segunda vez não pergunta de novo', async () => {
  const before = (await asked()).length
  await command('Reiniciar inteligência')
  await status().getByText('Analisando o projeto').waitFor()
  await status().getByText('Analisando o projeto').waitFor({ state: 'detached', timeout: 60_000 })
  assert.equal((await asked()).length, before)
})

test('ao fechar, não sobra nenhum programa rodando', async () => {
  await answer(1)
  await app.close()
  app = null
  if (process.platform !== 'win32') return
  const running = () => execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'luau-lsp.exe','rojo.exe','Microsoft.CodeAnalysis.LanguageServer.exe' -and $_.CommandLine -like '*${base.split('\\').at(-1)}*' }).Count`], { encoding: 'utf8' }).trim()
  await until(() => running() === '0', 'sobrou um servidor rodando')
})

test('não houve erros no console', () => assert.deepEqual(errors, []))
