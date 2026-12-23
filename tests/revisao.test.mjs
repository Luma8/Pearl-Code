// Marcas do Git na margem e a revisão das mudanças, em um repositório criado só para o teste.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { acceptIn, diffLines, linesOf, undoIn } from '../src/renderer/src/review/hunks.ts'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
const packaged = process.env.PEARL_EXE
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-revisao-')))
const project = join(base, 'projeto')

let app
let page
const errors = []
const shot = async (name) => {
  if (!shots) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(shots, `${name}.png`) })
}
const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const file = (name) => join(project, name)
const read = (name) => readFileSync(file(name), 'utf8')
const until = async (check, message, ms = 10_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(message)
}
const open = async (name) => {
  await page.keyboard.press('Control+P')
  await page.locator('.palette input').fill(name)
  await page.locator('.palette li').first().waitFor()
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  await page.locator('.tab[aria-selected="true"]', { hasText: name }).waitFor()
}
const marks = (kind) => page.locator(`.code-host[data-shown] .git-${kind}`)
const card = (name) => page.locator('.r-card').filter({ has: page.locator('.r-title .label', { hasText: name }) })
const answer = (response) =>
  app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async () => ({ response })
  }, response)

const JOGADOR = [
  'public class Jogador',
  '{',
  '    int vida = 100;',
  '    int moedas = 0;',
  '',
  '    void Andar()',
  '    {',
  '        mover(1);',
  '    }',
  '',
  '    void Pular()',
  '    {',
  '        subir(2);',
  '    }',
  '',
  '    void Cair()',
  '    {',
  '        descer(3);',
  '    }',
  '}',
  ''
].join('\r\n')
const MUDADO = JOGADOR.replace('vida = 100', 'vida = 250').replace('        subir(2);\r\n', '').replace('descer(3);', 'descer(3);\r\n        poeira();')

before(async () => {
  mkdirSync(project)
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Teste')
  git('config', 'user.email', 'teste@example.com')
  git('config', 'core.autocrlf', 'true')
  writeFileSync(file('Jogador.cs'), JOGADOR)
  writeFileSync(file('velho.txt'), 'vai sumir\n')
  writeFileSync(file('igual.txt'), 'nada muda aqui\n')
  // "ação" em Windows-1252, como nos arquivos antigos.
  writeFileSync(file('antigo.txt'), Buffer.from('acao\r\nfim\r\n', 'latin1'))
  git('add', '-A')
  git('commit', '-q', '-m', 'começo')

  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), project, `--user-data-dir=${join(base, 'perfil')}`],
    timeout: 30_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: '' }
  })
  page = await app.firstWindow()
  await isolate(app)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900))
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.locator('.tree-row').first().waitFor()
})
afterEach(async (t) => t.passed === false && (await shot('falha-revisao-' + t.name.slice(0, 20).replace(/\W/g, '_'))))
after(async () => {
  if (app) {
    await answer(1)
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
})

test('aceitar ou desfazer todos os trechos chega sempre ao outro texto', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const text = () => Array.from({ length: Math.floor(random() * 9) }, () => 'abc'[Math.floor(random() * 3)] + (random() < 0.2 ? '\r\n' : '\n')).join('') + (random() < 0.5 ? 'x' : '')
  for (let i = 0; i < 3000; i++) {
    const [a, b] = [text(), text()]
    const hunks = diffLines(linesOf(a), linesOf(b)).reverse()
    assert.deepEqual(linesOf(hunks.reduce((t, h) => acceptIn(t, b, h), a)), linesOf(b), JSON.stringify([a, b]))
    assert.deepEqual(linesOf(hunks.reduce((t, h) => undoIn(a, t, h), b)), linesOf(a), JSON.stringify([a, b]))
  }
})

test('a margem marca o que foi incluído, alterado e apagado', async () => {
  await open('Jogador.cs')
  await page.waitForTimeout(600)
  assert.equal(await page.locator('.git-mark').count(), 0)
  // Mudança feita por fora, como a do Claude.
  writeFileSync(file('Jogador.cs'), MUDADO)
  await marks('modified').first().waitFor()
  assert.equal(await marks('modified').count(), 1)
  assert.equal(await marks('deleted').count(), 1)
  assert.equal(await marks('added').count(), 1)
  await shot('60-margem')
})

test('clicar na marca mostra como era, e desfazer volta só aquele trecho', async () => {
  await marks('modified').first().click()
  const peek = page.locator('.git-peek')
  await peek.waitFor()
  assert.match(await peek.innerText(), /Antes era assim/)
  assert.match((await peek.locator('pre').innerText()).replace(/\u00a0/g, ' '), /int vida = 100;/)
  await shot('61-como-era')
  await marks('modified').first().click()
  await peek.waitFor({ state: 'detached' })

  await marks('deleted').first().click()
  await peek.getByRole('button', { name: 'Desfazer' }).click()
  await marks('deleted').first().waitFor({ state: 'detached' })
  await page.keyboard.press('Control+S')
  await until(() => read('Jogador.cs').includes('subir(2);\r\n'), 'a linha apagada não voltou')
  assert.ok(read('Jogador.cs').includes('vida = 250'), 'os outros trechos não podem mudar')
  await page.keyboard.press('Control+Z')
  await marks('deleted').first().waitFor()
  await page.keyboard.press('Control+S')
  await until(() => read('Jogador.cs') === MUDADO, 'Ctrl+Z não recuperou o trecho')
})

test('Alt+F5 anda pelas mudanças do arquivo', async () => {
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Alt+F5')
  await page.locator('.git-peek', { hasText: '1 de 3' }).waitFor()
  await page.keyboard.press('Alt+F5')
  await page.locator('.git-peek', { hasText: '2 de 3' }).waitFor()
  await page.keyboard.press('Shift+Alt+F5')
  await page.locator('.git-peek', { hasText: '1 de 3' }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.git-peek').waitFor({ state: 'detached' })
})

test('a revisão junta todos os arquivos, com antes e depois', async () => {
  rmSync(file('velho.txt'))
  writeFileSync(file('Novo.cs'), 'public class Novo {}\n')
  writeFileSync(file('antigo.txt'), Buffer.from('ação\r\nfim\r\n', 'latin1'))
  await page.keyboard.press('Control+Shift+D')
  await page.locator('.review').waitFor()
  await until(async () => (await page.locator('.r-card').count()) === 4, 'faltam arquivos na revisão')
  assert.match(await page.locator('.r-bar').innerText(), /4 arquivos para revisar/)
  assert.equal(await card('igual.txt').count(), 0)
  await card('Jogador.cs').locator('.r-hunk').nth(2).waitFor()
  assert.equal(await card('Jogador.cs').locator('.r-hunk').count(), 3)
  const first = card('Jogador.cs').locator('.r-hunk').first()
  assert.match(await first.locator('code[data-kind="old"]').innerText(), /vida.=.100/)
  assert.match(await first.locator('code[data-kind="new"]').innerText(), /vida.=.250/)
  await until(async () => /ação/.test(await card('antigo.txt').innerText()), 'o arquivo antigo perdeu os acentos')
  await shot('62-revisao')
})

test('aceitar um trecho leva só ele para o próximo commit', async () => {
  const disk = read('Jogador.cs')
  await card('Jogador.cs').locator('.r-hunk').first().getByRole('button', { name: 'Aceitar' }).click()
  await until(async () => (await card('Jogador.cs').locator('.r-hunk').count()) === 2, 'o trecho aceito continua na lista')
  const staged = git('show', ':Jogador.cs')
  assert.match(staged, /vida = 250/)
  assert.match(staged, /subir\(2\)/)
  assert.doesNotMatch(staged, /poeira/)
  assert.doesNotMatch(staged, /\r/, 'o índice guarda LF com autocrlf')
  assert.equal(read('Jogador.cs'), disk, 'aceitar não mexe no arquivo')
})

test('aceitar um trecho mantém a codificação antiga do arquivo', async () => {
  await card('antigo.txt').getByRole('button', { name: 'Aceitar', exact: true }).click()
  await card('antigo.txt').waitFor({ state: 'detached' })
  const bytes = execFileSync('git', ['show', ':antigo.txt'], { cwd: project })
  assert.deepEqual([...bytes], [...Buffer.from('ação\nfim\n', 'latin1')])
})

test('desfazer um trecho muda o arquivo e dá para voltar atrás', async () => {
  const jogador = card('Jogador.cs')
  await jogador.locator('.r-hunk').last().getByRole('button', { name: 'Desfazer' }).click()
  await until(() => !read('Jogador.cs').includes('poeira'), 'o trecho não foi desfeito')
  assert.ok(read('Jogador.cs').includes('vida = 250'))
  await page.getByRole('button', { name: 'Voltar atrás' }).click()
  await until(() => read('Jogador.cs') === MUDADO, 'voltar atrás não recuperou o trecho')
  await until(async () => (await jogador.locator('.r-hunk').count()) === 2, 'a revisão não mostrou o trecho de novo')
  assert.equal(await page.getByRole('button', { name: 'Voltar atrás' }).count(), 0)
})

test('desfazer também funciona com o arquivo fechado', async () => {
  await page.getByRole('button', { name: 'Fechar Jogador.cs' }).click({ force: true })
  await card('Jogador.cs').locator('.r-hunk').last().getByRole('button', { name: 'Desfazer' }).click()
  const without = MUDADO.replace('        poeira();\r\n', '')
  await until(() => read('Jogador.cs') === without, 'o trecho não foi desfeito no disco, com o mesmo fim de linha')
  await page.getByRole('button', { name: 'Voltar atrás' }).click()
  await until(() => read('Jogador.cs') === MUDADO, 'voltar atrás não recuperou o trecho')
})

test('desfazer um arquivo inteiro pede confirmação', async () => {
  await answer(1)
  await card('velho.txt').getByRole('button', { name: 'Desfazer velho.txt' }).click()
  await page.waitForTimeout(500)
  assert.equal(await card('velho.txt').count(), 1)
  await answer(0)
  await card('velho.txt').getByRole('button', { name: 'Desfazer velho.txt' }).click()
  await card('velho.txt').waitFor({ state: 'detached' })
  assert.match(read('velho.txt'), /vai sumir/)
})

test('com pouco espaço, o antes e o depois ficam um embaixo do outro', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 800))
  await page.locator('.r-body:not([data-wide])').first().waitFor()
  await until(async () => (await card('Jogador.cs').locator('.r-body[data-wide]').count()) === 0, 'continua lado a lado')
  await shot('63-revisao-estreita')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900))
})

test('aceitar tudo esvazia a revisão', async () => {
  await page.getByRole('button', { name: 'Aceitar tudo', exact: true }).click()
  await page.locator('.review .empty').waitFor()
  assert.match(git('status', '--porcelain'), /^A {2}Novo\.cs$/m)
  assert.match(git('status', '--porcelain'), /^M {2}Jogador\.cs$/m)
  await shot('64-revisao-vazia')
})

test('o botão ao lado de dividir fecha todas as abas, perguntando antes de perder algo', async () => {
  await open('igual.txt')
  await page.locator('.code-host[data-shown] .monaco-editor').first().click()
  await page.keyboard.type('x')
  await page.locator('.tab[data-dirty]').waitFor()
  const button = page.getByRole('button', { name: 'Fechar todas as abas' })
  await shot('65-fechar-todas')
  // Cancelar mantém tudo aberto.
  await answer(2)
  await button.click()
  await page.waitForTimeout(400)
  assert.equal(await page.locator('.tab').count(), 2)
  await answer(1)
  await button.click()
  await page.locator('.welcome').waitFor()
  assert.equal(await page.locator('.tab').count(), 0)
  assert.equal(read('igual.txt'), 'nada muda aqui\n')
  assert.deepEqual(errors, [])
})
