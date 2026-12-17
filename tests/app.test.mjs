// Abre o Pearl Code de verdade (a versão compilada em out/) num projeto temporário e o usa como um usuário.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, afterEach, before, test } from 'node:test'
import electronPath from 'electron'
import { _electron } from 'playwright-core'
import { themes } from '../src/shared/themes.ts'
import { isolate } from './isolar.mjs'

const appDir = resolve(import.meta.dirname, '..')
const shots = process.env.SHOTS
/** Aponte para dist/win-unpacked/Pearl Code.exe para testar a versão empacotada. */
const packaged = process.env.PEARL_EXE
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'pearl-code-')))
const project = join(base, 'loja')
const file = (...parts) => join(project, ...parts)
const read = (...parts) => readFileSync(file(...parts), 'utf8')
const git = (...args) => execFileSync('git', args, { env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1' }, cwd: project, encoding: 'utf8' })

let app
let page
const errors = []

async function launch(...args) {
  app = await _electron.launch({
    executablePath: packaged ?? electronPath,
    args: [...(packaged ? [] : [appDir]), `--user-data-dir=${join(base, 'perfil')}`, ...args],
    timeout: 30_000,
    env: { ...process.env, ELECTRON_RENDERER_URL: '' }
  })
  page = await app.firstWindow()
  await isolate(app)
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.waitForSelector('.statusbar')
}

/** Troca as caixas de diálogo nativas por uma resposta fixa. */
const answer = (response, filePath) =>
  app.evaluate(
    ({ dialog }, [response, filePath]) => {
      dialog.showMessageBox = async () => ({ response })
      dialog.showOpenDialog = async () => ({ canceled: !filePath, filePaths: [filePath] })
      dialog.showSaveDialog = async () => ({ canceled: !filePath, filePath })
    },
    [response, filePath]
  )

const shot = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
const row = (name) => page.locator('.tree-row', { has: page.getByText(name, { exact: true }) })
const tab = (name) => page.locator('.tab', { has: page.getByText(name, { exact: true }) })
const code = () => page.locator('.group[data-active] .code-host[data-shown] .view-lines').last()
const status = () => page.locator('.statusbar')
const until = async (check, message) => {
  const end = Date.now() + 10_000
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 60))
  }
  await shot('falha')
  assert.fail(message)
}
async function quickOpen(text) {
  await page.keyboard.press('Control+p')
  await page.locator('.palette input').fill(text)
  const name = await page.locator('.palette li[aria-selected="true"] .label').innerText()
  await page.keyboard.press('Enter')
  await page.locator('.group[data-active] .tab[aria-selected="true"]', { hasText: name }).waitFor()
}
async function command(text) {
  await page.keyboard.press('Control+Shift+P')
  await page.locator('.palette input').fill('>' + text)
  await page.locator('.palette li').first().waitFor()
  await page.keyboard.press('Enter')
}
const typeAtEnd = async (text) => {
  await page.keyboard.press('Control+End')
  await page.keyboard.type(text)
}

before(async () => {
  mkdirSync(file('src', 'componentes'), { recursive: true })
  mkdirSync(file('node_modules', 'lixo'), { recursive: true })
  writeFileSync(file('node_modules', 'lixo', 'index.js'), 'calcularTotal')
  writeFileSync(
    file('src', 'carrinho.ts'),
    `import { formatar } from './moeda'\n\nexport interface Item {\n  nome: string\n  preco: number\n  quantidade: number\n}\n\n/** Soma o carrinho e aplica o desconto. */\nexport function calcularTotal(itens: Item[], desconto = 0): string {\n  const bruto = itens.reduce((soma, item) => soma + item.preco * item.quantidade, 0)\n  const total = bruto * (1 - desconto)\n  return formatar(total)\n}\n`
  )
  writeFileSync(file('src', 'moeda.ts'), `export const formatar = (valor: number) => \`R$ \${valor.toFixed(2)}\`\n`)
  writeFileSync(
    file('src', 'componentes', 'Carrinho.tsx'),
    `import { calcularTotal, type Item } from '../carrinho'\n\nexport function Carrinho({ itens }: { itens: Item[] }) {\n  return (\n    <section className="carrinho">\n      {itens.map((item) => <p key={item.nome}>{item.nome}</p>)}\n      <strong>{calcularTotal(itens)}</strong>\n    </section>\n  )\n}\n`
  )
  writeFileSync(file('antigo.txt'), Buffer.from('Preço é ação\r\nsegunda\r\n', 'latin1'))
  writeFileSync(file('config.json'), '{\n  "loja": "Centro", // comentário\n  "ativa": true\n}\n')
  writeFileSync(file('dados.bin'), Buffer.from([1, 0, 2, 0, 3]))
  writeFileSync(file('README.md'), '# Loja\n\nProjeto de **exemplo**.\n')
  writeFileSync(file('tsconfig.json'), '{ "compilerOptions": { "strict": true, "jsx": "preserve", "module": "esnext", "moduleResolution": "bundler", "noEmit": true } }')
  writeFileSync(file('src', 'jsx.d.ts'), 'declare namespace JSX { interface IntrinsicElements { [tag: string]: any } }\n')
  writeFileSync(file('src', 'total.py'), 'def somar(a: int, b: int) -> int:\n    return a + b\n')
  writeFileSync(file('src', 'uso.py'), 'from total import somar\n\nprint(somar(1, 2))\n')
  if (process.platform === 'win32') {
    // Um projeto malicioso poderia trazer o próprio git.exe; este só falha se for executado.
    writeFileSync(file('git.exe'), 'isto não é um programa')
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'teste@example.com')
  git('config', 'user.name', 'Teste')
  git('config', 'core.autocrlf', 'false')
  writeFileSync(file('.gitignore'), 'node_modules\n')
  git('add', '.')
  git('commit', '-qm', 'início')
  await launch()
})

afterEach(async (t) => t.passed === false && (await shot('falha-' + t.name.slice(0, 20).replace(/\W/g, '_'))))

after(async () => {
  if (app) {
    await answer(1)
    await app.close()
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('abre na tela inicial e carrega uma pasta', async () => {
  await page.getByRole('heading', { name: 'Pearl Code' }).waitFor()
  await shot('1-inicio')
  await answer(0, project)
  await page.locator('.welcome').getByText('Abrir pasta').click()
  await row('src').waitFor()
  await page.locator('.titlebar .branch').getByText('main').waitFor()
})

test('abre arquivos pela árvore com cores de sintaxe', async () => {
  await row('src').click()
  await row('carrinho.ts').dblclick()
  await code().getByText('calcularTotal').waitFor()
  await until(
    async () => (await code().locator('span[class*="mtk"]').evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).color)).size)) >= 6,
    'o código deveria ter várias cores'
  )
  await status().getByText('TypeScript').waitFor()
  await shot('2-editor')
})

test('clique simples reaproveita a aba temporária', async () => {
  await row('moeda.ts').click()
  await tab('moeda.ts').waitFor()
  await row('README.md').click()
  await tab('README.md').waitFor()
  assert.equal(await tab('moeda.ts').count(), 0)
  assert.equal(await tab('carrinho.ts').count(), 1)
})

test('edita, marca como não salvo e grava no disco', async () => {
  await quickOpen('moeda')
  await code().getByText('formatar').waitFor()
  await typeAtEnd('// editado')
  await page.locator('.tab[data-dirty]').waitFor()
  await page.keyboard.press('Control+s')
  await until(() => read('src', 'moeda.ts').endsWith('// editado'), 'o arquivo deveria ter sido salvo')
  await until(async () => !(await page.locator('.tab[data-dirty]').count()), 'a aba deveria estar salva')
})

test('preserva Windows-1252 e CRLF', async () => {
  await quickOpen('antigo')
  await status().getByText('Windows-1252').waitFor()
  await status().getByText('CRLF').waitFor()
  assert.match(await code().innerText(), /Preço.é.ação/)
  await typeAtEnd('fim')
  await page.keyboard.press('Control+s')
  const expected = Buffer.from('Preço é ação\r\nsegunda\r\nfim', 'latin1')
  await until(() => readFileSync(file('antigo.txt')).equals(expected), 'os bytes originais deveriam ser mantidos')
})

test('recarrega mudanças externas e avisa sobre conflitos', async () => {
  await quickOpen('README')
  await code().getByText('Loja').waitFor()
  writeFileSync(file('README.md'), '# Mudou por fora\n')
  await code().getByText('Mudou por fora').waitFor()
  await typeAtEnd('minha')
  writeFileSync(file('README.md'), '# Outra versão\n')
  await new Promise((r) => setTimeout(r, 600))
  assert.match(await code().innerText(), /minha/)
  await answer(2)
  await page.keyboard.press('Control+s')
  await new Promise((r) => setTimeout(r, 400))
  assert.equal(read('README.md'), '# Outra versão\n', 'cancelar não pode sobrescrever')
  await answer(0)
  await page.keyboard.press('Control+s')
  await until(() => read('README.md').includes('minha'), 'manter a minha versão deveria gravar')
})

test('busca em todos os arquivos respeitando o .gitignore', async () => {
  await page.keyboard.press('Control+Shift+F')
  await page.locator('[data-autofocus="search"]').fill('calcularTotal')
  await page.getByText('3 resultados em 2 arquivos').waitFor()
  await shot('3-busca')
  await page.locator('.result-line').first().click()
  await status().getByText(/selecionados/).waitFor()
  await page.getByLabel('Usar expressão regular').click()
  await page.locator('[data-autofocus="search"]').fill('calc(')
  await page.getByText('Expressão regular inválida.').waitFor()
  await page.getByLabel('Usar expressão regular').click()
})

test('cria, renomeia e apaga pelo explorador', async () => {
  await page.keyboard.press('Control+Shift+E')
  await row('src').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Novo arquivo' }).click()
  await page.locator('.name-input').fill('novo.ts')
  await page.keyboard.press('Enter')
  await tab('novo.ts').waitFor()
  assert.ok(existsSync(file('src', 'novo.ts')))

  await page.keyboard.type('const a = 1')
  await row('novo.ts').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Renomear' }).click()
  await page.locator('.name-input').fill('renomeado.ts')
  await page.keyboard.press('Enter')
  await tab('renomeado.ts').waitFor()
  assert.ok(existsSync(file('src', 'renomeado.ts')) && !existsSync(file('src', 'novo.ts')))
  assert.equal(await page.locator('.tab[data-dirty]').count(), 1, 'o texto não salvo continua na aba')
  await page.keyboard.press('Control+s')
  await until(() => read('src', 'renomeado.ts') === 'const a = 1', 'deveria salvar no nome novo')
})

test('mostra diff, prepara e faz commit', async () => {
  await page.keyboard.press('Control+Shift+G')
  await page.locator('.change', { hasText: 'README.md' }).locator('.change-main').click()
  await page.locator('.code-host[data-shown] .monaco-diff-editor').waitFor()
  await page.locator('.code-host[data-shown]').getByText('Projeto').first().waitFor()
  await shot('4-git')
  await page.locator('.change', { hasText: 'README.md' }).hover()
  await page.getByLabel('Preparar README.md').click()
  await page.getByText('Preparados').waitFor()
  await page.locator('.git-top textarea').fill('atualiza leia-me')
  await page.getByRole('button', { name: 'Commitar 1 arquivo' }).click()
  await until(() => git('log', '-1', '--format=%s').trim() === 'atualiza leia-me', 'o commit deveria existir')
  assert.equal(git('show', '--name-only', '--format=').trim(), 'README.md')
})

test('executa comandos no terminal', async () => {
  await page.keyboard.press('Control+j')
  await page.locator('.terminal-view .xterm-rows').waitFor()
  await until(async () => /loja/.test(await page.locator('.xterm-rows').innerText()), 'o terminal deveria abrir na pasta do projeto')
  await page.keyboard.type('echo ("lu" + "ma-ok")')
  await page.keyboard.press('Enter')
  await until(async () => /luma-ok/.test(await page.locator('.xterm-rows').innerText()), 'o comando deveria responder')
  await shot('5-terminal')
  await page.keyboard.press('Control+j')
})

test('aponta erros de sintaxe', async () => {
  await quickOpen('renomeado')
  await typeAtEnd('\nconst = ')
  await page.keyboard.press('Control+Shift+M')
  await page.locator('.problems .error').first().waitFor()
  await page.keyboard.press('Control+Shift+M')
  await answer(1)
  await page.keyboard.press('Control+w')
  await until(async () => !(await tab('renomeado.ts').count()), 'a aba deveria fechar')
  assert.equal(read('src', 'renomeado.ts'), 'const a = 1', 'descartar não pode gravar')
})

test('modo leitura bloqueia a edição', async () => {
  await quickOpen('Carrinho.tsx')
  await code().getByText('section').first().waitFor()
  await page.keyboard.press('F9')
  await page.getByText('Sair do modo leitura').waitFor()
  await typeAtEnd('xyz')
  await shot('6-leitura')
  assert.equal(await page.locator('.tab[data-dirty]').count(), 0)
  await page.keyboard.press('F9')
})

test('troca o tema e mostra arquivo binário', async () => {
  await command('tema claro')
  await page.waitForSelector('html[data-theme="pearl-light"]')
  await until(
    async () => (await code().locator('span[class*="mtk"]').evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).color)).size)) >= 6,
    'o código deveria continuar colorido'
  )
  await shot('7-claro')
  await command('tema claro')
  await page.waitForSelector('html[data-theme="pearl-dark"]')
  await quickOpen('dados.bin')
  await page.getByText('é um arquivo binário').waitFor()
})

test('escolhe um tema do Vermeer com prévia', async () => {
  const shown = () => page.evaluate(() => document.documentElement.dataset.theme)
  const saved = () => JSON.parse(readFileSync(join(base, 'perfil', 'settings.json'), 'utf8'))['workbench.theme']
  const option = (name) => page.locator('.palette li', { hasText: name })
  await quickOpen('Carrinho.tsx')
  const before = saved()

  // Percorrer mostra o tema sem gravar, e Esc volta ao anterior.
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+t')
  await page.locator('.palette li[aria-selected="true"]', { hasText: 'Pearl escuro' }).waitFor()
  assert.equal(await page.locator('.palette li').count(), Object.keys(themes).length)
  await page.keyboard.press('ArrowUp')
  await until(async () => (await shown()) === 'vermeer-delft', 'a prévia deveria aparecer')
  assert.equal(saved(), before)
  await page.keyboard.press('Escape')
  await until(async () => (await shown()) === before, 'Esc deveria voltar ao tema anterior')

  for (const [name, theme] of Object.entries(themes)) {
    await page.getByLabel('Escolher tema').click()
    await option(theme.label).hover()
    await until(async () => (await shown()) === name, 'a prévia deveria seguir o mouse')
    if (name === 'vermeer-brinco') await shot('40-temas')
    await option(theme.label).click()
    await until(() => saved() === name, 'deveria gravar o tema')
    assert.equal(await shown(), name)
    const painted = await page.evaluate(() => [getComputedStyle(document.body).getPropertyValue('--bg'), getComputedStyle(document.querySelector('.code-host[data-shown] .monaco-editor')).backgroundColor])
    const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(theme.bg.slice(i, i + 2), 16)).join(', ')})`
    assert.deepEqual(painted, [theme.bg, rgb])
    await page.waitForTimeout(shots ? 800 : 0)
    await shot(`41-${name}`)
  }
  // Alternar claro e escuro vai e volta entre os dois últimos usados.
  await command('tema claro')
  await until(async () => (await shown()) === 'pearl-dark', 'deveria ir para o escuro')
  await command('tema claro')
  await until(async () => (await shown()) === 'vermeer-delft', 'deveria voltar ao claro usado')
  await command('tema claro')
  await until(() => saved() === 'pearl-dark', 'deveria gravar o escuro')
})

test('Ctrl+Shift+H muda a barra lateral de lado sem mexer no editor', async () => {
  await quickOpen('Carrinho.tsx')
  const x = async (selector) => (await page.locator(selector).first().boundingBox()).x
  const layout = async () => [await x('.activity'), await x('.sidebar'), await x('.main')]
  const isLeft = async () => { const [tools, side, main] = await layout(); return tools < side && side < main }
  const isRight = async () => { const [tools, side, main] = await layout(); return main < side && side < tools }
  const width = async () => (await page.locator('.sidebar').boundingBox()).width
  const drag = async (dx) => {
    const box = await page.locator('.resizer.x').first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + 200, { steps: 4 })
    await page.mouse.up()
  }
  assert.ok(await isLeft(), 'o padrão é a esquerda')
  await page.evaluate(() => (document.querySelector('.monaco-editor').dataset.same = 'sim'))
  const before = await width()
  await page.keyboard.press('Control+Shift+H')
  await until(isRight, 'a barra deveria ir para a direita')
  assert.equal(await page.locator('.monaco-editor[data-same]').count(), 1, 'o editor não pode ser recriado')
  await page.waitForTimeout(500)
  await shot('8-barra-direita')
  await drag(-40)
  assert.ok(Math.abs((await width()) - before - 40) <= 2, 'arrastar para a esquerda aumenta a barra')
  await page.keyboard.press('Control+Shift+H')
  await until(isLeft, 'a barra deveria voltar para a esquerda')
  await page.waitForTimeout(500)
  await drag(-40)
  assert.ok(Math.abs((await width()) - before) <= 2, 'do outro lado, o mesmo gesto diminui')
  await shot('8-barra-esquerda')
})

test('"Sem título" pede um destino ao salvar', async () => {
  await page.keyboard.press('Control+n')
  await page.keyboard.type('print("oi")')
  await answer(0, file('script.py'))
  await page.keyboard.press('Control+s')
  await tab('script.py').waitFor()
  await status().getByText('Python').waitFor()
  assert.equal(read('script.py'), 'print("oi")')
  // O foco continua no editor, no mesmo ponto.
  await page.keyboard.type(' # fim')
  await page.keyboard.press('Control+s')
  await until(() => read('script.py') === 'print("oi") # fim', 'deveria continuar editando depois de salvar')
})

/** Põe o cursor sobre a primeira ocorrência de um texto, pela busca do editor. */
async function caretAt(text) {
  await code().click()
  await page.keyboard.press('Control+f')
  await page.locator('.find-widget.visible textarea[aria-label="Localizar"]:focus').waitFor()
  await page.keyboard.press('Control+a')
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await status().getByText(/selecionados/).waitFor()
  await page.keyboard.press('Escape')
}
const active = (name) => page.locator('.group[data-active] .tab[aria-selected="true"]', { hasText: name })

test('vai para a definição em arquivo fechado e volta', async () => {
  await page.keyboard.press('Control+Shift+P')
  await page.locator('.palette input').fill('>fechar todas as abas')
  await page.keyboard.press('Enter')
  await until(async () => !(await page.locator('.tab').count()), 'todas as abas deveriam fechar')
  await quickOpen('Carrinho.tsx')
  await caretAt('calcularTotal')
  await page.keyboard.press('F12')
  await active('carrinho.ts').waitFor()
  await status().getByText('Ln 10, Col 17').waitFor()
  await page.keyboard.press('Alt+ArrowLeft')
  await active('Carrinho.tsx').waitFor()
  await page.keyboard.press('Alt+ArrowRight')
  await active('carrinho.ts').waitFor()
})

test('mostra documentação e referências do projeto inteiro', async () => {
  await caretAt('calcularTotal')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+i')
  await page.locator('.monaco-hover').getByText('Soma o carrinho').waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+F12')
  await page.locator('.peekview-widget .reference-file', { hasText: 'Carrinho.tsx' }).waitFor()
  await shot('8-referencias')
  await page.keyboard.press('Escape')
})

test('aponta erros de tipo em outro arquivo enquanto digita', async () => {
  writeFileSync(file('src', 'erro.ts'), "import { formatar } from './moeda'\n\nexport const x = formatar('texto')\n")
  await page.keyboard.press('Control+Shift+E')
  await row('erro.ts').waitFor()
  await quickOpen('erro.ts')
  await status().getByText('Ln 1, Col 1').waitFor()
  await until(async () => (await status().locator('button[title="Problemas"]').innerText()).trim().startsWith('1'), 'deveria haver 1 erro de tipo')
  await page.keyboard.press('Control+Shift+M')
  await page.locator('.problems').getByText(/not assignable|não é atribuível|não pode ser atribuído/).waitFor()
  await shot('9-erros')
  await page.keyboard.press('Control+Shift+M')
  await quickOpen('moeda.ts')
  await caretAt('valor: number')
  await page.keyboard.type('valor: any')
  await until(async () => (await status().locator('button[title="Problemas"]').innerText()).trim().startsWith('0'), 'corrigir um arquivo deveria limpar o erro do outro')
  await page.keyboard.press('Control+s')
})

test('completa nomes de outros arquivos e cria o import', async () => {
  await quickOpen('erro.ts')
  await typeAtEnd('export const y = calcularTo')
  const suggestion = page.locator('.suggest-widget .monaco-list-row', { hasText: 'calcularTotal' }).first()
  await suggestion.waitFor()
  // A linha existir não basta: o nome precisa estar dentro dela, e não cortado.
  const [line, name] = [await suggestion.boundingBox(), await suggestion.locator('.label-name').first().boundingBox()]
  assert.ok(name.width > 60 && name.y >= line.y - 1 && name.y + name.height <= line.y + line.height + 1, 'o texto da sugestão deveria aparecer')
  await shot('10-completar')
  await page.keyboard.press('Tab')
  await until(async () => /calcularTotal.*from.*carrinho/.test((await code().innerText()).replace(/\u00a0/g, ' ').replace(/\n/g, ' ')), 'o import deveria ser criado')
  await page.keyboard.press('Control+s')
})

test('renomeia em todo o projeto', async () => {
  await quickOpen('moeda.ts')
  await caretAt('formatar')
  await page.keyboard.press('F2')
  await page.locator('.rename-box input').waitFor()
  await page.locator('.rename-box input').fill('emReais')
  await page.keyboard.press('Enter')
  await page.getByText(/3 arquivos alterados/).waitFor()
  await until(async () => (await page.locator('.tab[data-dirty]').count()) === 3, 'os 3 arquivos deveriam aguardar conferência')
  assert.ok(!read('src', 'carrinho.ts').includes('emReais'), 'nada é gravado sem a pessoa salvar')
  await command('salvar tudo')
  await until(() => ['moeda.ts', 'carrinho.ts', 'erro.ts'].every((f) => read('src', f).includes('emReais') && !read('src', f).includes('formatar')), 'os 3 arquivos deveriam usar o nome novo')
})

test('busca símbolos no projeto', async () => {
  await page.keyboard.press('Control+t')
  await page.locator('.palette input').fill('#calcularT')
  await page.locator('.palette li', { hasText: 'calcularTotal' }).first().waitFor()
  await page.keyboard.press('Enter')
  await active('carrinho.ts').waitFor()
})

test('entende Python', async () => {
  await quickOpen('uso.py')
  await status().getByText('Python').waitFor()
  await until(async () => !(await status().getByText('Analisando').count()), 'o Pyright deveria iniciar')
  await caretAt('somar')
  await page.keyboard.press('F12')
  await active('total.py').waitFor()
})

const group = (index) => page.locator('.group').nth(index)
const groupCount = (n) => until(async () => (await page.locator('.group').count()) === n, `deveria haver ${n} divisão(ões)`)
const namesIn = (index) => group(index).locator('.tab .label').allInnerTexts()
const textIn = async (index) => (await group(index).locator('.code-host[data-shown] .view-lines').last().innerText()).replace(/\u00a0/g, ' ')

test('divide o editor e edita o mesmo arquivo dos dois lados', async () => {
  await command('fechar todas as abas')
  await until(async () => !(await page.locator('.tab').count()), 'todas as abas deveriam fechar')
  await quickOpen('README.md')
  await page.keyboard.press('Control+\\')
  await groupCount(2)
  assert.deepEqual([await namesIn(0), await namesIn(1)], [['README.md'], ['README.md']])
  await typeAtEnd('lado direito')
  await until(async () => (await textIn(0)).includes('lado direito'), 'a edição deveria aparecer na outra divisão')
  assert.equal(await page.locator('.tab[data-dirty]').count(), 2)

  // Fechar um lado não pergunta nada, porque o arquivo continua aberto no outro.
  await answer(2)
  await page.keyboard.press('Control+w')
  await groupCount(1)
  assert.equal(await page.locator('.tab[data-dirty]').count(), 1)
  await page.keyboard.press('Control+s')
  await until(() => read('README.md').includes('lado direito'), 'deveria salvar')
})

test('cada divisão tem suas abas, seu cursor e seu foco', async () => {
  await page.keyboard.press('Control+p')
  await page.locator('.palette input').fill('uso.py')
  await page.locator('.palette li', { hasText: 'uso.py' }).waitFor()
  await page.keyboard.press('Control+Enter')
  await groupCount(2)
  await active('uso.py').waitFor()
  assert.deepEqual([await namesIn(0), await namesIn(1)], [['README.md'], ['uso.py']])
  await status().getByText('Python').waitFor()
  await page.keyboard.press('Control+1')
  await status().getByText('Markdown').waitFor()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Control+2')
  await status().getByText('Ln 1, Col 1').waitFor()
  await quickOpen('total.py')
  assert.deepEqual([await namesIn(0), await namesIn(1)], [['README.md'], ['uso.py', 'total.py']])
  await group(0).locator('.view-lines').last().click()
  await status().getByText('Markdown').waitFor()
})

test('move e arrasta abas entre as divisões', async () => {
  await page.keyboard.press('Control+2')
  await page.keyboard.press('Control+Alt+ArrowLeft')
  await until(async () => (await namesIn(0)).length === 2, 'a aba deveria ir para a esquerda')
  assert.deepEqual([await namesIn(0), await namesIn(1)], [['README.md', 'total.py'], ['uso.py']])

  const strip = (i, name) => group(i).locator('.tab', { hasText: name })
  await strip(0, 'total.py').dragTo(strip(0, 'README.md'), { targetPosition: { x: 5, y: 15 } })
  await until(async () => (await namesIn(0))[0] === 'total.py', 'arrastar deveria reordenar')
  // Última aba de um lado: a divisão some.
  await strip(1, 'uso.py').dragTo(group(0).locator('.editor-stack'))
  await groupCount(1)
  assert.deepEqual((await namesIn(0)).sort(), ['README.md', 'total.py', 'uso.py'])
  // Borda direita: cria uma divisão.
  const box = await group(0).locator('.editor-stack').boundingBox()
  await strip(0, 'uso.py').dragTo(group(0).locator('.editor-stack'), { targetPosition: { x: box.width - 30, y: 200 } })
  await groupCount(2)
  assert.deepEqual(await namesIn(1), ['uso.py'])
  // Arquivo da árvore.
  await page.keyboard.press('Control+Shift+E')
  await row('config.json').dragTo(group(0).locator('.editor-stack'))
  await active('config.json').waitFor()
  assert.ok((await namesIn(0)).includes('config.json'))
  assert.equal(await page.locator('.drop-zone').count(), 0)
})

test('abre a definição ao lado e volta', async () => {
  await page.keyboard.press('Control+1')
  await quickOpen('Carrinho.tsx')
  await caretAt('calcularTotal')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('F12')
  await group(1).locator('.tab[aria-selected="true"]', { hasText: 'carrinho.ts' }).waitFor()
  await status().getByText('Ln 10, Col 17').waitFor()
  assert.equal(await group(0).locator('.tab[aria-selected="true"] .label').innerText(), 'Carrinho.tsx')
  await shot('12-dividido')
  await page.keyboard.press('Alt+ArrowLeft')
  await active('Carrinho.tsx').waitFor()
  await groupCount(2)
})

test('limita a três divisões e redimensiona', async () => {
  const widths = () => page.locator('.group').evaluateAll((all) => all.map((g) => Math.round(g.getBoundingClientRect().width)))
  const [before] = await widths()
  const bar = await page.locator('.editor-area .resizer').boundingBox()
  await page.mouse.move(bar.x, bar.y + 200)
  await page.mouse.down()
  await page.mouse.move(bar.x + 120, bar.y + 200, { steps: 4 })
  await page.mouse.up()
  const [left, right] = await widths()
  assert.ok(Math.abs(left - before - 120) < 4, `a divisória deveria seguir o mouse: ${before} → ${left}`)
  await page.keyboard.press('Control+\\')
  await groupCount(3)
  await page.keyboard.press('Control+\\')
  await page.getByText('até 3 divisões').waitFor()
  await groupCount(3)
  await page.keyboard.press('Control+w')
  await groupCount(2)
  assert.ok(left > right)
})

test('reabre a pasta e as abas na próxima execução', async () => {
  const before = [await namesIn(0), await namesIn(1)]
  await new Promise((r) => setTimeout(r, 600))
  await answer(1)
  await app.close()
  await launch()
  await groupCount(2)
  assert.deepEqual([await namesIn(0), await namesIn(1)], before)
  await page.locator('.titlebar .branch').getByText('main').waitFor()
})

test('não houve erros no console', () => assert.deepEqual(errors, []))
