// As áreas do Unity e do Claude na barra lateral. O Claude Code de verdade nunca roda aqui: no lugar dele
// fica um claude.cmd falso, que só repete o que recebe, para o teste não usar a conta de ninguém.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
const packaged = process.env.PEARL_EXE
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-barra-')))
const game = join(base, 'jogo')
const bin = join(base, 'bin')
const home = join(base, 'casa')

let app
let page
const errors = []
const shot = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
const tool = (name) => page.locator('.activity').getByRole('button', { name })
// As linhas longas quebram no terminal; junta tudo para procurar o texto.
const terminal = () => ({ innerText: async () => (await page.locator('.side-view .xterm-rows').innerText()).replace(/\s*\n\s*/g, '') })
const until = async (check, message, ms = 10_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(message)
}

before(async () => {
  for (const dir of ['Assets/UI', 'ProjectSettings', 'Assets/Scripts']) mkdirSync(join(game, dir), { recursive: true })
  mkdirSync(bin, { recursive: true })
  mkdirSync(home, { recursive: true })
  // Uma versão que ninguém tem instalada: o teste nunca abre o Unity de verdade.
  writeFileSync(join(game, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 1234.5.6f1\n')
  writeFileSync(join(game, 'Assets', 'UI', 'Menu.uxml'), '<ui:UXML xmlns:ui="UnityEngine.UIElements">\n    <ui:Button text="Jogar" />\n</ui:UXML>\n')
  writeFileSync(join(game, 'Assets', 'Scripts', 'Jogador.cs'), 'public class Jogador {}\n')
  // Tira do PATH qualquer Claude Code instalado na máquina.
  const path = (process.env.Path ?? process.env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir && !['claude.cmd', 'claude.exe', 'claude'].some((name) => existsSync(join(dir, name))))
  const env = { ...process.env, ELECTRON_RENDERER_URL: '', APPDATA: home, USERPROFILE: home, HOME: home }
  delete env.PATH
  env.Path = [bin, ...path].join(delimiter)
  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), game, `--user-data-dir=${join(base, 'perfil')}`],
    timeout: 30_000,
    env
  })
  page = await app.firstWindow()
  await isolate(app)
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.locator('.tree-row').first().waitFor()
})
afterEach(async (t) => t.passed === false && (await shot('falha-barra-' + t.name.slice(0, 20).replace(/\W/g, '_'))))
after(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 1 })))
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
})

test('a área do Unity mostra o projeto, as telas e as ações', async () => {
  await tool('Mostrar Unity').click()
  const view = page.locator('.unity-view')
  await view.getByText('Unity 1234.5.6f1').waitFor()
  await view.getByText('Não conectado').waitFor()
  await view.getByRole('button', { name: 'Conectar este projeto' }).waitFor()
  await view.locator('.u-row').filter({ hasText: 'Menu' }).waitFor()
  assert.equal(await view.locator('.u-row .dir').first().innerText(), 'Assets\\UI')
  await shot('barra-unity')
  await view.locator('.u-row').filter({ hasText: 'Menu' }).click()
  await page.locator('.tab[aria-selected="true"]').filter({ hasText: 'Menu.uxml' }).filter({ hasText: 'tela' }).waitFor()
  // Sem o Unity dessa versão instalado, explica em vez de falhar calado.
  await view.getByRole('button', { name: 'Abrir no Unity' }).click()
  await page.locator('.toast.error').filter({ hasText: 'Não encontrei o Unity 1234.5.6f1' }).waitFor()
  await page.locator('.toast.error button').click()
  await tool('Mostrar Unity').click()
  assert.equal(await page.locator('.unity-view').count(), 0)
})

test('sem o Claude Code instalado, explica como instalar', async () => {
  await tool('Mostrar Claude').click()
  await page.getByText('O Claude Code não está instalado neste computador.').waitFor()
  await until(async () => (await page.locator('.sidebar').boundingBox()).width >= 440, 'a lateral não abriu espaço para o Claude')
  await shot('barra-sem-claude')
})

test('o Claude roda na lateral, recebe o arquivo aberto e as teclas', async () => {
  writeFileSync(join(bin, 'claude.cmd'), '@echo off\r\necho Claude falso em %CD%\r\n:de-novo\r\nset /p pedido=\r\necho Recebi: %pedido%\r\ngoto de-novo\r\n')
  await page.getByRole('button', { name: 'Procurar de novo' }).click()
  await until(async () => /Claude falso em .*jogo/.test(await terminal().innerText()), 'o Claude não abriu na pasta do projeto')
  await page.locator('.activity').getByRole('button', { name: 'Mostrar explorador' }).click()
  await page.locator('.tree-row').filter({ hasText: 'Assets' }).first().click()
  await page.locator('.tree-row').filter({ hasText: 'Scripts' }).click()
  await page.locator('.tree-row').filter({ hasText: 'Jogador.cs' }).click()
  await tool('Mostrar Claude').click()
  // A conversa continua a mesma depois de trocar de área.
  await until(async () => /Claude falso/.test(await terminal().innerText()), 'o terminal do Claude se perdeu')
  await page.getByRole('button', { name: 'Mencionar o arquivo aberto' }).click()
  await page.keyboard.type('explique')
  await page.keyboard.press('Enter')
  await until(async () => /Recebi: @Assets\/Scripts\/Jogador\.cs explique/.test(await terminal().innerText()), `recebeu: ${await terminal().innerText()}`)
  // Ctrl+T é atalho do editor, mas com o Claude em uso vai para ele.
  await page.keyboard.press('Control+t')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.palette').count(), 0)
  await shot('barra-claude')
  await page.getByRole('button', { name: 'Encerrar o Claude' }).click()
  await page.getByText('O Claude terminou.').waitFor()
  await page.getByRole('button', { name: 'Abrir de novo' }).click()
  await until(async () => /Claude falso/.test(await terminal().innerText()), 'o Claude não abriu de novo')
  await page.getByRole('button', { name: 'Recomeçar a conversa' }).click()
  await until(async () => (await page.locator('.side-view .terminal-host').count()) === 1 && /Claude falso/.test(await terminal().innerText()), 'o Claude não recomeçou')
  assert.equal(await page.locator('.panel').count(), 0)
})

test('nenhum erro na interface', () => assert.deepEqual(errors, []))
