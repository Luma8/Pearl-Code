// Projetos Unity. Sem o Unity instalado, o console é imitado; com PEARL_UNITY apontando para um projeto
// já aberto pelo Unity (com os .csproj gerados), o C# também é testado com as referências de verdade.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
const packaged = process.env.PEARL_EXE
const real = process.env.PEARL_UNITY
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-unity-')))
const profile = join(base, 'perfil')
const game = join(base, 'jogo')
const scripts = join(game, 'Assets', 'Scripts')
const log = join(game, 'Library', 'PearlCode', 'console.jsonl')
const { csharp } = JSON.parse(readFileSync(join(appDir, 'ferramentas.json'), 'utf8'))

const PLAYER = `using UnityEngine;

public class Jogador : MonoBehaviour
{
    [SerializeField] private float velocidade = 5f;
    private Rigidbody corpo;

    private void Awake()
    {
        corpo = GetComponent<Rigidbody>();
    }

    public void Pular()
    {
        Debug.Log("Pulou! ação");
        corpo.AddForce(Vector3.up * velocidade);
    }
}
`

let app
let page
const errors = []

const answer = (response, path) =>
  app.evaluate(
    ({ dialog }, [response, path]) => {
      dialog.showMessageBox = async () => ({ response })
      dialog.showOpenDialog = async () => ({ canceled: !path, filePaths: [path] })
      dialog.showSaveDialog = async () => ({ canceled: !path, filePath: path })
    },
    [response, path]
  )
const shot = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
const status = () => page.locator('.statusbar')
const row = (name) => page.locator('.tree-row').filter({ hasText: name })
const code = async () => (await page.locator('.code-host[data-shown] .view-lines').last().innerText()).replace(/ /g, ' ')
const until = async (check, message, ms = 10_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(message)
}
async function command(text) {
  await page.keyboard.press('Control+Shift+P')
  await page.locator('.palette input').fill('>' + text)
  await page.locator('.palette li').first().waitFor()
  await page.keyboard.press('Enter')
}
const unityWrites = (...entries) =>
  appendFileSync(log, entries.map((e) => JSON.stringify({ type: 'log', message: '', stack: '', file: '', line: 0, column: 0, ...e }) + '\n').join(''))
/** Chama o app como o pacote do Unity faz. */
const openFromUnity = (...args) =>
  new Promise((done) => spawn(packaged ?? electronPath, [...(packaged ? [] : [appDir]), `--user-data-dir=${profile}`, ...args], { env: { ...process.env, ELECTRON_RENDERER_URL: '' } }).on('exit', done))

before(async () => {
  if (real) cpSync(real, game, { recursive: true, filter: (path) => !/[\\/](Temp|Logs|obj)$/.test(path) })
  mkdirSync(scripts, { recursive: true })
  mkdirSync(join(game, 'Library', 'PearlCode'), { recursive: true })
  mkdirSync(join(game, 'ProjectSettings'), { recursive: true })
  rmSync(join(game, 'Packages', 'com.pearlcode.unity'), { recursive: true, force: true })
  rmSync(log, { force: true })
  if (!real) writeFileSync(join(game, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.6.2f1\n')
  writeFileSync(join(scripts, 'Jogador.cs'), PLAYER)
  writeFileSync(join(scripts, 'Jogador.cs.meta'), 'guid: 1234\n')
  mkdirSync(join(profile, 'csharp'), { recursive: true })
  if (process.env.PEARL_CSHARP) symlinkSync(process.env.PEARL_CSHARP, join(profile, 'csharp', csharp.version), 'junction')
  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), `--user-data-dir=${profile}`],
    timeout: 30_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: '' }
  })
  page = await app.firstWindow()
  await isolate(app)
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.waitForSelector('.welcome')
})
afterEach(async (t) => t.passed === false && (await shot('falha-unity-' + t.name.slice(0, 20).replace(/\W/g, '_'))))
after(async () => {
  if (app) {
    await answer(1)
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
})

test('reconhece o projeto e esconde o que o Unity gera', async () => {
  await answer(1, game)
  await command('Abrir pasta')
  await row('Assets').waitFor()
  await status().getByText('Unity: conectar').waitFor()
  assert.equal(await row('Library').count(), 0)
  assert.equal(await row('.csproj').count(), 0)
  await row('Assets').first().click()
  await row('Scripts').first().click()
  await row('Jogador.cs').waitFor()
  assert.equal(await row('.meta').count(), 0)
})

test('conectar copia o pacote para o projeto', async () => {
  await answer(1)
  await status().getByText('Unity: conectar').click()
  await page.waitForTimeout(500)
  const target = join(game, 'Packages', 'com.pearlcode.unity')
  assert.ok(!existsSync(target), 'cancelar não pode copiar nada')
  await answer(0)
  await status().getByText('Unity: conectar').click()
  await status().getByText('Unity', { exact: true }).waitFor()
  assert.ok(existsSync(join(target, 'Editor', 'PearlEditor.cs')))
  if (packaged) assert.equal(JSON.parse(readFileSync(join(game, 'Library', 'PearlCode', 'app.json'), 'utf8')).exe.toLowerCase(), resolve(packaged).toLowerCase())
})

test('mostra o console, explica o erro e leva à linha', async () => {
  const stack = 'Jogador.Pular () (at Assets/Scripts/Jogador.cs:16)\nUnityEngine.Debug:LogException(Exception)\n'
  unityWrites(
    { type: 'clear-all' },
    { message: 'Pulou! ação', stack: 'UnityEngine.Debug:Log (object)\nJogador:Pular () (at Assets/Scripts/Jogador.cs:15)\n' },
    { message: 'Pulou! ação', stack: 'UnityEngine.Debug:Log (object)\nJogador:Pular () (at Assets/Scripts/Jogador.cs:15)\n' },
    { type: 'warning', message: 'Vida baixa' },
    { type: 'error', message: 'NullReferenceException: Object reference not set to an instance of an object', stack }
  )
  await status().getByText('Unity', { exact: false }).last().click()
  const logs = page.locator('.logs')
  await logs.getByText('Pulou! ação').waitFor()
  assert.equal(await logs.locator('.log-item').count(), 3, 'mensagens iguais seguidas viram uma só')
  await logs.getByText('Algo usado nesta linha está vazio').waitFor()
  await logs.getByText('NullReferenceException').click()
  await page.locator('.tab[aria-selected="true"]', { hasText: 'Jogador.cs' }).waitFor()
  await status().getByText('Ln 16').waitFor()
  await page.waitForTimeout(400)
  await shot('30-unity-console')
  unityWrites({ type: 'clear-compile' }, { type: 'error', message: 'error CS1002: ; expected', file: 'Assets\\Scripts\\Jogador.cs', line: 10, column: 5 })
  await logs.getByText('Falta um ponto e vírgula').waitFor()
  unityWrites({ type: 'clear-compile' })
  await logs.getByText('CS1002').waitFor({ state: 'detached' })
  assert.equal(await logs.locator('.log-item').count(), 3, 'compilar de novo só apaga os erros de compilação')
})

test('duplo clique no Unity abre na mesma janela, na linha certa', async () => {
  await openFromUnity(game, `${join(scripts, 'Jogador.cs')}:10:9`)
  await status().getByText('Ln 10, Col 9').waitFor()
  assert.equal(app.windows().length, 1)
})

test('cria script com o nome do arquivo e sugere as mensagens do Unity', async () => {
  const path = join(scripts, 'Inimigo.cs')
  await answer(0, path)
  await command('Unity: novo script')
  await page.locator('.palette li', { hasText: 'MonoBehaviour' }).click()
  await page.locator('.tab[aria-selected="true"]', { hasText: 'Inimigo.cs' }).waitFor()
  assert.match(readFileSync(path, 'utf8'), /public class Inimigo : MonoBehaviour/)
  await answer(1)
  // Logo depois da chave que abre a classe.
  await openFromUnity(game, `${path}:4:2`)
  await status().getByText('Ln 4, Col 2').waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.type('OnTriggerEn')
  const item = page.locator('.suggest-widget.visible .monaco-list-row', { hasText: 'OnTriggerEnter' }).first()
  await item.waitFor()
  await shot('31-unity-sugestoes')
  await page.keyboard.press('Enter')
  await until(async () => /private void OnTriggerEnter\(Collider other\)/.test(await code()), 'deveria completar o método inteiro')
  // Dentro do método as mensagens não fazem sentido.
  await page.keyboard.type('OnTriggerEn')
  await page.waitForTimeout(1200)
  const offered = await page.locator('.suggest-widget.visible .monaco-list-row').allInnerTexts()
  assert.ok(!offered.some((text) => /Unity/.test(text)), `não deveria sugerir aqui: ${offered}`)
  await page.keyboard.press('Escape')
})

test('renomear leva o .meta junto', async () => {
  await row('Jogador.cs').click()
  await page.keyboard.press('F2')
  const input = page.locator('.tree input')
  await input.fill('Heroi.cs')
  await input.press('Enter')
  await until(() => existsSync(join(scripts, 'Heroi.cs')), 'deveria renomear')
  await until(() => existsSync(join(scripts, 'Heroi.cs.meta')), 'o .meta deveria ir junto')
  assert.ok(!existsSync(join(scripts, 'Jogador.cs.meta')))
  assert.equal(readFileSync(join(scripts, 'Heroi.cs.meta'), 'utf8'), 'guid: 1234\n')
})

test('C# entende a API do Unity', { skip: !real && 'defina PEARL_UNITY' }, async () => {
  const path = join(scripts, 'Vilao.cs')
  await answer(0, path)
  // O Unity está fechado: o script novo precisa funcionar antes de ele refazer os projetos.
  await command('Unity: novo script')
  await page.locator('.palette li', { hasText: 'MonoBehaviour' }).click()
  await page.locator('.tab[aria-selected="true"]', { hasText: 'Vilao.cs' }).waitFor()
  await command('C#: ativar')
  // Dentro do Start.
  await openFromUnity(game, `${path}:6:6`)
  await status().getByText('Ln 6').waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.type('transform.Rota')
  await until(async () => {
    if ((await page.locator('.suggest-widget.visible .monaco-list-row').allInnerTexts()).some((t) => t.startsWith('Rotate'))) return true
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+Space')
    await page.waitForTimeout(800)
    return false
  }, 'deveria sugerir Rotate', 90_000)
  await page.waitForTimeout(400)
  await shot('32-unity-csharp')
  await page.keyboard.press('Escape')
  await page.keyboard.type('te(Vector3.up);')
  const ownErrors = () => page.locator('.code-host[data-shown] .squiggly-error').count()
  await until(async () => (await ownErrors()) === 0, 'o código correto não pode ter erros', 30_000)
  await page.waitForTimeout(1500)
  assert.equal(await ownErrors(), 0)
  await shot('33-unity-sem-erros')
  assert.match(await code(), /transform\.Rotate\(Vector3\.up\);/)
})

test('não houve erros no console', () => assert.deepEqual(errors, []))
