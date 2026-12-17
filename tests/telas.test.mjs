// UI Toolkit: leitura de UXML e USS, sugestões e o visualizador de telas. As medidas esperadas vieram de telas
// iguais abertas no Unity 6000.6, então uma diferença aqui é uma diferença para o jogo.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { buildScreen, panelSize, walk } from '../src/renderer/src/uitk/screen.ts'
import { parseUss } from '../src/renderer/src/uitk/uss.ts'
import { parseUxml, writingAt } from '../src/renderer/src/uitk/uxml.ts'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
const packaged = process.env.PEARL_EXE
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-telas-')))
const game = join(base, 'jogo')
const ui = join(game, 'Assets', 'UI')

const HUD = `<ui:UXML xmlns:ui="UnityEngine.UIElements" xmlns:g="Jogo.UI">
    <Style src="project://database/Assets/UI/Hud.uss?fileID=1&amp;guid=2&amp;type=3#Hud" />
    <ui:Template name="Vida" src="Vida.uxml" />
    <ui:VisualElement name="raiz" class="raiz">
        <ui:Label name="titulo" text="Fase 1" class="titulo" />
        <ui:VisualElement name="linha" class="linha">
            <ui:VisualElement name="a" class="caixa" />
            <ui:VisualElement name="b" class="caixa caixa--larga" style="height: 30px;" />
        </ui:VisualElement>
        <g:BarraDeVida name="barra" class="barra" value="0.5" />
        <ui:Instance template="Vida" name="vida1">
            <ui:AttributeOverrides element-name="quanto" text="75" />
        </ui:Instance>
        <ui:Button name="jogar" text="Jogar" class="botao" />
        <ui:Label name="escondido" text="Fim de jogo" class="fim" />
    </ui:VisualElement>
</ui:UXML>
`
const HUD_USS = `@import url("Cores.uss");

.raiz { flex-grow: 1; padding: 20px; }
.titulo { font-size: 20px; color: var(--principal); margin: 0; padding: 0; }
.linha { flex-direction: row; width: 400px; }
.caixa { width: 100px; height: 50px; background-color: #336699; }
.caixa--larga { flex-grow: 1; width: auto; }
.barra { width: 200px; height: 12px; }
.botao { width: 160px; }
.botao:hover { background-color: rgb(255, 0, 0); }
.fim { display: none; }
`
const write = (name, text) => writeFileSync(join(ui, name), text)

let app
let page
const errors = []
const shot = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
const until = async (check, message, ms = 10_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail(message)
}
const code = async () => (await page.locator('.code-host[data-shown] .view-lines').first().innerText()).replace(/\u00a0/g, ' ')
const open = async (name) => {
  await page.keyboard.press('Control+P')
  await page.locator('.palette input').fill(name)
  await page.locator('.palette li').filter({ hasText: name }).first().click()
  await page.locator('.tab[aria-selected="true"]').filter({ hasText: name }).first().waitFor()
}
const goTo = async (line) => {
  await page.keyboard.press('Control+G')
  await page.locator('.palette input').fill(`:${line}`)
  await page.keyboard.press('Enter')
  await page.locator('.palette').waitFor({ state: 'detached' })
}
const ideas = async () => (await page.locator('.suggest-widget.visible .monaco-list-row .label-name').allInnerTexts())
/** Lugar e cor de um elemento da tela, nas unidades do USS. O desenho fica em uma raiz isolada da página. */
const measure = (index) =>
  page.evaluate((index) => {
    const host = document.querySelector('.screen-host')
    const all = host.shadowRoot?.querySelectorAll('.e') ?? []
    if (!all[index]) return null
    const origin = host.getBoundingClientRect()
    const scale = origin.width / host.offsetWidth
    const box = all[index].getBoundingClientRect()
    return { box: [box.x - origin.x, box.y - origin.y, box.width, box.height].map((v) => Math.round(v / scale)), color: getComputedStyle(all[index]).backgroundColor, text: all[index].textContent }
  }, index)

before(async () => {
  mkdirSync(ui, { recursive: true })
  mkdirSync(join(game, 'ProjectSettings'), { recursive: true })
  writeFileSync(join(game, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.6.2f1\n')
  write('Hud.uxml', HUD)
  write('Hud.uss', HUD_USS)
  write('Cores.uss', ':root { --principal: #FFCC00; --fundo: rgba(0, 0, 0, 0.5); }\n')
  write('Vida.uxml', '<ui:UXML xmlns:ui="UnityEngine.UIElements">\n    <ui:Label name="quanto" text="100" />\n</ui:UXML>\n')
  write('Painel.asset', [
    '%YAML 1.1', 'MonoBehaviour:', '  m_Script: {fileID: 19101, guid: 0000000000000000e000000000000000, type: 0}', '  m_Name: Painel',
    '  themeUss: {fileID: 1, guid: 0123456789abcdef0123456789abcdef, type: 3}', '  m_ScaleMode: 2', '  m_Scale: 1',
    '  m_ReferenceResolution: {x: 1200, y: 800}', '  m_ScreenMatchMode: 0', '  m_Match: 1', ''
  ].join('\n'))
  write('Tema.tss', '@import url("unity-theme://default");\n.unity-button { color: #00FF00; }\n')
  write('Tema.tss.meta', 'fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n')
  write('Agua.shader', 'Shader "Jogo/Agua"\n{\n    Properties { _Cor ("Cor", Color) = (1,1,1,1) }\n}\n')
  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), game, `--user-data-dir=${join(base, 'perfil')}`],
    timeout: 30_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: '' }
  })
  page = await app.firstWindow()
  await isolate(app)
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.locator('.tree-row').first().waitFor()
})
afterEach(async (t) => t.passed === false && (await shot('falha-telas-' + t.name.slice(0, 20).replace(/\W/g, '_'))))
after(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 1 })))
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
})

// ---------------------------------------------------------------- leitura

test('UXML pela metade ainda é lido, com o erro no lugar certo', () => {
  const error = (text) => parseUxml(text).error?.message ?? null
  assert.equal(error(HUD), null)
  assert.equal(error('<!-- a --><a b="x > y"><c /></a>'), null)
  assert.match(error('<a><b></a>'), /Falta fechar <b>/)
  assert.match(error('<a><b/></c></a>'), /<\/c> fecha algo/)
  assert.match(error('<a b="1><c /></a>'), /aspas de b/)
  assert.match(error('<a b=1 />'), /entre aspas/)
  assert.match(error('<a><b<c /></a>'), /Falta fechar a etiqueta <b>/)
  assert.match(error(''), /nenhum elemento/)
  assert.equal(parseUxml('<a><b<c x="&lt;&#233;&amp;" /></a>').root.children[1].attributes[0].value, '<é&')
  // Todo começo do arquivo precisa ser aceito: é o que acontece enquanto se digita.
  for (let i = 0; i < HUD.length; i++) parseUxml(HUD.slice(0, i))
  for (let i = 0; i < HUD_USS.length; i++) parseUss(HUD_USS.slice(0, i))
})

test('sabe o que está sendo escrito no UXML', () => {
  const kind = (text) => writingAt(text, text.length)
  assert.deepEqual(kind('<a>\n<ui:La'), { kind: 'tag', typed: 'ui:La' })
  assert.deepEqual(kind('<ui:Label text="a b" cl'), { kind: 'attribute', tag: 'ui:Label', typed: 'cl', present: ['text'] })
  assert.deepEqual(kind('<ui:Label class="um do'), { kind: 'value', tag: 'ui:Label', name: 'class', typed: 'um do' })
  assert.deepEqual(kind('<a></'), { kind: 'close', typed: '' })
  assert.equal(kind('<a text="b"> oi'), null)
  assert.equal(kind('<!-- <ui:La'), null)
})

test('a regra mais forte vale, e as variáveis chegam aos filhos', () => {
  const files = {
    '/t.uxml': '<UXML xmlns="UnityEngine.UIElements"><Style src="/t.uss" /><VisualElement name="pai" class="p"><Label name="x" class="a b" /><Label name="y" enabled="false" /></VisualElement></UXML>',
    '/t.uss': `:root { --cor: red; --margem: 4px; }
.p { color: var(--cor); --cor: blue; letter-spacing: 3px; }
.p > Label { margin: var(--margem) 8px; font-size: 150%; }
#x { width: 10px; } .a.b { width: 20px; height: 5px } .b { height: 9px; flex: 1; }
VisualElement .a { opacity: var(--nada); padding: var(--nada, 7px); }
Label:disabled { color: green; } Label:hover { width: 99px; }`
  }
  const { root, warnings } = buildScreen('/t.uxml', { sources: { text: (p) => files[p] ?? null, resolve: (url) => url } })
  const style = (name) => Object.fromEntries([...[...walk(root)].find((e) => e.name === name).style].map(([k, v]) => [k, v.value]))
  assert.deepEqual(warnings, [])
  const x = style('x')
  assert.equal(x.width, '10px')
  assert.equal(x.height, '5px')
  assert.equal(x.color, 'blue')
  assert.equal(x['letter-spacing'], '3px')
  assert.equal(x['margin-left'], '8px')
  assert.equal(x['margin-top'], '4px')
  assert.equal(x['padding-left'], '7px')
  assert.equal(x.opacity, undefined)
  assert.equal(x['font-size'], '21px')
  assert.deepEqual([x['flex-grow'], x['flex-shrink'], x['flex-basis']], ['1', '1', '0%'])
  assert.equal(style('y').color, 'green')
})

test('modelos que se incluem e arquivos que faltam viram avisos', () => {
  const files = {
    '/a.uxml': '<UXML><Style src="/falta.uss" /><Template name="A" src="/a.uxml" /><Instance template="A" /><Instance template="B" /></UXML>'
  }
  const { warnings } = buildScreen('/a.uxml', { sources: { text: (p) => files[p] ?? null, resolve: (url) => url } })
  assert.deepEqual(warnings, ['Não encontrei falta.uss.', 'a.uxml inclui a si mesmo.', 'O modelo "B" não foi declarado com <Template>.'])
})

test('a escala do painel segue a conta do Unity', () => {
  const panel = (fit, match) => ({ mode: 2, scale: 1, reference: [1920, 1080], fit, match })
  const size = (...args) => panelSize(...args).map((v) => Math.round(v * 100) / 100)
  // Resultados lidos no Unity para as mesmas telas.
  assert.deepEqual(size([3440, 1440], panel(0, 1)), [2580, 1080])
  assert.deepEqual(size([1080, 2400], panel(0, 0.5)), [775.66, 1723.69])
  assert.deepEqual(size([2560, 1080], panel(1, 0)), [1920, 810])
  assert.deepEqual(size([2560, 1080], panel(2, 0)), [2560, 1080])
  assert.deepEqual(size([1920, 1080], null), [1920, 1080])
})

// ---------------------------------------------------------------- no app

test('o visualizador abre ao lado e desenha com as medidas do Unity', async () => {
  await open('Hud.uxml')
  await page.getByRole('button', { name: 'Ver a tela' }).click()
  await page.locator('.screen-frame[data-ready]').waitFor()
  assert.equal(await page.locator('.group').count(), 2)
  // 1080 de altura em um painel de referência 800, com match 1: a altura vira 800.
  await until(async () => (await measure(0))?.box.join() === '0,0,1422,800', 'a tela não respeitou o PanelSettings')
  assert.deepEqual((await measure(1)).box, [0, 0, 1422, 800])
  assert.deepEqual((await measure(2)).box.slice(0, 2), [20, 20])
  assert.equal((await measure(2)).box[3], 23)
  assert.deepEqual((await measure(3)).box, [20, 43, 400, 50])
  assert.deepEqual((await measure(4)).box, [20, 43, 100, 50])
  assert.deepEqual((await measure(5)).box, [120, 43, 300, 30])
  assert.equal((await measure(4)).color, 'rgb(51, 102, 153)')
  assert.deepEqual((await measure(6)).box, [20, 93, 200, 12])
  // O texto trocado pelo modelo e o botão com o tamanho padrão.
  assert.equal((await measure(8)).text, '75')
  assert.equal((await measure(9)).box[3], 38)
  assert.equal(await page.locator('.frame.custom').count(), 1)
  assert.equal(await page.locator('.screen-problem').count(), 0)
  await shot('telas-hud')
})

test('digitar no código redesenha a tela, sem salvar', async () => {
  await open('Hud.uss')
  await goTo(6)
  await page.keyboard.press('End')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  for (let i = 0; i < 7; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.type('#00FF00')
  await until(async () => (await measure(4)).color === 'rgb(0, 255, 0)', `a cor não mudou: ${await code()}`)
  // A regra em que o cursor está acende os elementos dela.
  assert.equal(await page.locator('.frame.marked').count(), 2)
  await page.getByText('Esta regra vale para 2 elementos').waitFor()
  assert.match(readFileSync(join(ui, 'Hud.uss'), 'utf8'), /#336699/)
  await page.keyboard.press('Control+Z')
})

test('mudança feita fora do editor também aparece', async () => {
  write('Vida.uxml', '<ui:UXML xmlns:ui="UnityEngine.UIElements">\n    <ui:Label name="quanto" text="100" />\n    <ui:Label text="de fora" />\n</ui:UXML>\n')
  await until(async () => (await measure(9)).text === 'de fora', 'a tela não mudou')
})

test('clicar na tela leva ao código, e o cursor acende o elemento', async () => {
  const host = await page.locator('.screen-host').boundingBox()
  const scale = host.width / 1422.2
  await page.mouse.move(host.x + 200 * scale, host.y + 60 * scale)
  await page.locator('.frame.hovered').filter({ hasText: 'VisualElement#b.caixa.caixa--larga' }).waitFor()
  await page.mouse.click(host.x + 200 * scale, host.y + 60 * scale)
  await page.locator('.statusbar').getByText('Ln 8, Col 13').waitFor()
  const inspector = page.locator('.inspector')
  await inspector.locator('strong').filter({ hasText: 'VisualElement#b.caixa.caixa--larga' }).waitFor()
  await inspector.getByText('300 × 30').waitFor()
  // O atributo style vence, e a altura de .caixa aparece riscada.
  assert.equal(await inspector.locator('article').first().locator('code').innerText(), 'Atributo style')
  const height = inspector.locator('article').filter({ has: page.locator('code', { hasText: /^\.caixa$/ }) }).locator('.decl').filter({ hasText: 'height' })
  assert.equal(await height.getAttribute('data-off'), 'true')
  await shot('telas-regras')
  await height.click()
  await page.locator('.statusbar').getByText('Ln 6, Col 24').waitFor()
  await page.locator('.tab[aria-selected="true"]').filter({ hasText: 'Hud.uss' }).waitFor()

  await open('Hud.uxml')
  await goTo(5)
  await page.locator('.frame.selected').filter({ hasText: 'Label#titulo' }).waitFor()
  await inspector.getByText('var(--principal)').waitFor()
})

test('simula :hover e mostra o que está escondido', async () => {
  await goTo(14)
  const inspector = page.locator('.inspector')
  await inspector.locator('strong').filter({ hasText: 'Button#jogar' }).waitFor()
  await inspector.getByText('.botao:hover').waitFor()
  await inspector.getByRole('button', { name: ':hover' }).click()
  await until(async () => (await measure(10)).color === 'rgb(255, 0, 0)', 'o botão não ficou como no :hover')
  await goTo(15)
  await page.getByText('Este elemento está escondido').waitFor()
  assert.deepEqual((await measure(11)).box.slice(2), [0, 0])
  await page.getByRole('button', { name: 'Mostrar escondidos' }).click()
  await until(async () => (await measure(11)).box[3] > 0, 'o elemento continuou escondido')
  await page.getByRole('button', { name: 'Mostrar também' }).click()
})

test('outros tamanhos de tela refazem a conta', async () => {
  await page.getByTitle('Tamanho da tela').click()
  await page.getByRole('menuitem', { name: /Celular em pé/ }).click()
  await until(async () => (await measure(0)).box.join() === '0,0,360,800', `a tela ficou com ${(await measure(0)).box}`)
  await shot('telas-celular')
  await page.getByTitle('Tamanho da tela').click()
  await page.getByRole('menuitem', { name: /Full HD/ }).click()
})

test('de um .uss, abre a tela que usa a folha', async () => {
  await open('Vida.uxml')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('v')
  await page.locator('.tab[aria-selected="true"]').filter({ hasText: 'Vida.uxml' }).filter({ hasText: 'tela' }).waitFor()
  await open('Cores.uss')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('v')
  await page.locator('.tab[aria-selected="true"]').filter({ hasText: 'Hud.uxml' }).filter({ hasText: 'tela' }).waitFor()
  assert.equal(await page.locator('.group').count(), 2)
})

// ---------------------------------------------------------------- sugestões e avisos

test('sugere elementos, atributos e classes no UXML', async () => {
  await open('Hud.uxml')
  await goTo(5)
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('<ui:Lab', { delay: 40 })
  await until(async () => (await ideas())[0] === 'ui:Label', `sugeriu ${await ideas()}`)
  await page.keyboard.press('Tab')
  await until(async () => /<ui:Label text="" \/>/.test(await code()), 'o elemento não foi completado')
  await page.keyboard.type('Oi')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type(' cla', { delay: 40 })
  await until(async () => (await ideas())[0] === 'class', `sugeriu ${await ideas()}`)
  await page.keyboard.press('Tab')
  await until(async () => (await ideas()).includes('caixa--larga'), `as classes não apareceram: ${await ideas()}`)
  await page.keyboard.type('caixa--', { delay: 40 })
  await page.keyboard.press('Tab')
  await until(async () => /class="caixa--larga"/.test(await code()), 'a classe não foi completada')
  await page.keyboard.press('Escape')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('<g:', { delay: 40 })
  await until(async () => (await ideas()).includes('g:BarraDeVida'), `o componente do projeto não apareceu: ${await ideas()}`)
  await page.keyboard.press('Escape')
})

test('um erro no UXML aparece na tela e nos problemas', async () => {
  await page.locator('.screen-problem').filter({ hasText: 'Linha 7' }).waitFor()
  await until(async () => (await page.locator('.code-host[data-shown] .squiggly-error').count()) > 0, 'o erro não foi sublinhado')
  for (let i = 0; i < 40 && (await page.locator('.tab[data-dirty]').count()); i++) await page.keyboard.press('Control+Z')
  await page.locator('.screen-problem').waitFor({ state: 'detached' })
})

test('sugere propriedades, variáveis e cores no USS, e avisa o que o Unity ignora', async () => {
  await open('Hud.uss')
  await page.keyboard.press('Control+End')
  await page.keyboard.type('.cai', { delay: 40 })
  await until(async () => (await ideas()).includes('.caixa'), `sugeriu ${await ideas()}`)
  await page.keyboard.press('Escape')
  await page.keyboard.type('xa { -unity-text-al', { delay: 30 })
  await until(async () => (await ideas())[0] === '-unity-text-align', `sugeriu ${await ideas()}`)
  await page.keyboard.press('Tab')
  await until(async () => (await ideas()).includes('middle-center'), `sugeriu ${await ideas()}`)
  await page.keyboard.type('middle-c', { delay: 40 })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type(' color: ', { delay: 40 })
  await until(async () => (await ideas())[0] === 'var(--fundo)' && (await ideas()).includes('var(--principal)'), `sugeriu ${await ideas()}`)
  await page.keyboard.press('Escape')
  await page.keyboard.type('red; gap: 4px;', { delay: 20 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+M')
  await page.getByText('O Unity não conhece "gap" e vai ignorar esta linha: use margin nos filhos.').waitFor()
  await page.keyboard.press('Control+Shift+M')
  await until(async () => (await page.locator('.code-host[data-shown] .colorpicker-color-decoration').count()) >= 2, 'as amostras de cor não apareceram')
  await shot('telas-uss')
  for (let i = 0; i < 60 && (await page.locator('.tab[data-dirty]').count()); i++) await page.keyboard.press('Control+Z')
})

test('shaders ganham cores', async () => {
  await open('Agua.shader')
  await page.locator('.statusbar').getByText('ShaderLab').waitFor()
  await until(async () => (await page.locator('.code-host[data-shown] .view-line').first().locator('span span').count()) > 1, 'o shader ficou sem cores')
})

test('renomear a tela mantém o desenho, e a sessão não guarda a aba', async () => {
  await page.locator('.tab').filter({ hasText: 'Hud.uxml' }).filter({ hasText: 'tela' }).click()
  await page.locator('.tree-row').filter({ hasText: 'Assets' }).first().click()
  await page.locator('.tree-row').filter({ hasText: 'UI' }).first().click()
  await page.locator('.tree-row').filter({ hasText: 'Hud.uxml' }).click()
  await page.locator('.tree-row').filter({ hasText: 'Hud.uxml' }).press('F2')
  await page.locator('.name-input').fill('Partida.uxml')
  await page.keyboard.press('Enter')
  await page.locator('.tab').filter({ hasText: 'Partida.uxml' }).filter({ hasText: 'tela' }).waitFor()
  await until(async () => (await measure(4))?.box[2] === 100, 'a tela sumiu')
  assert.equal(await page.locator('.screen-problem').count(), 0)
  await page.waitForTimeout(600)
  const saved = await page.evaluate(() => Object.values(localStorage).join())
  assert.match(saved, /Hud\.uss/)
  assert.doesNotMatch(saved, /screen:/)
})

test('nenhum erro na interface', () => assert.deepEqual(errors, []))
