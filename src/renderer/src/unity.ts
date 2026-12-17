import type { UnityLog } from '../../shared/types'
import { activeTab, openFile, openScreen } from './editor'
import { monaco } from './monaco'
import { attempt, basename, call, get, notify, relative, set } from './store'
import { projectScreens } from './uitk/files'

const MAX_LOGS = 1000

export async function detectUnity(): Promise<void> {
  const { root } = get()
  const unity = root ? await call('unity:project').catch(() => null) : null
  if (root === get().root) set({ unity })
}

export async function connectProject(): Promise<void> {
  if (!get().unity) throw new Error('Abra a pasta de um projeto Unity para conectar.')
  const detail =
    'O pacote "Pearl Code" será copiado para Packages/com.pearlcode.unity, dentro do projeto. Ele faz o Unity abrir scripts aqui e envia o console para o painel.\n\n' +
    'Se o projeto está no Git, o pacote aparece como arquivo novo.'
  if ((await call('dialog:confirm', 'Conectar este projeto ao Unity?', detail, ['Conectar', 'Cancelar'])) !== 0) return
  await call('unity:connect')
  set({ unityLogs: [] })
  await detectUnity()
  notify('Projeto conectado. Volte ao Unity, espere ele importar o pacote e aceite usar o Pearl Code para abrir scripts.')
}

// ---------------------------------------------------------------- console

export interface LogEntry extends UnityLog {
  id: number
  count: number
}

let nextId = 1
function addLogs(logs: UnityLog[]): void {
  let list = [...get().unityLogs]
  for (const log of logs) {
    if (log.type === 'clear-all') list = []
    else if (log.type === 'clear-log') list = list.filter((l) => l.compile)
    else if (log.type === 'clear-compile') list = list.filter((l) => !l.compile)
    else {
      const last = list.at(-1)
      if (last && last.message === log.message && last.type === log.type && last.stack === log.stack)
        list[list.length - 1] = { ...last, count: last.count + 1 }
      else list.push({ ...log, id: nextId++, count: 1 })
    }
  }
  set({ unityLogs: list.slice(-MAX_LOGS) })
}

/** Os erros que mais travam quem está começando, em português claro. */
const HELP: [RegExp, string][] = [
  [/NullReferenceException/, 'Algo usado nesta linha está vazio. Confira se o campo foi preenchido no Inspector ou se o GetComponent encontrou o componente.'],
  [/UnassignedReferenceException/, 'Um campo do script não foi preenchido. Selecione o objeto na cena e arraste o que falta no Inspector.'],
  [/MissingReferenceException/, 'O objeto já foi destruído, mas o código ainda tenta usá-lo. Antes de usar, confira se ele não é null.'],
  [/MissingComponentException/, 'O objeto não tem o componente pedido. Adicione no Inspector ou use [RequireComponent].'],
  [/IndexOutOfRangeException|ArgumentOutOfRangeException/, 'O código pediu uma posição que não existe na lista. A primeira é 0 e a última é o tamanho menos 1.'],
  [/UnityEngine\.Input class/, 'O projeto usa o Input System novo, e o código usa o antigo. Troque a leitura de teclas ou mude em Project Settings > Player > Active Input Handling.'],
  [/CS1002/, 'Falta um ponto e vírgula (;) no fim da instrução.'],
  [/CS1513/, 'Falta fechar uma chave (}).'],
  [/CS0103/, 'Este nome não existe aqui. Confira a escrita, com maiúsculas e minúsculas, e se a variável foi criada neste bloco.'],
  [/CS0246/, 'Este tipo não foi encontrado. Confira a escrita ou se falta um "using" no começo do arquivo.'],
  [/CS1061/, 'O objeto não tem esse método ou propriedade. Confira a escrita e o tipo da variável.'],
  [/CS0664/, 'Falta um "f" no fim do número, como em 1.5f.'],
  [/CS0029|CS0266/, 'O valor é de um tipo diferente do esperado por esta variável.']
]
export const helpFor = (log: UnityLog): string | undefined =>
  log.type === 'error' ? HELP.find(([pattern]) => pattern.test(log.message))?.[1] : undefined

// ---------------------------------------------------------------- modelos

interface Template {
  label: string
  detail: string
  code: (name: string) => string
}
const TEMPLATES: Template[] = [
  {
    label: 'MonoBehaviour',
    detail: 'Comportamento de um objeto da cena',
    code: (name) => `using UnityEngine;

public class ${name} : MonoBehaviour
{
    private void Start()
    {
    }

    private void Update()
    {
    }
}
`
  },
  {
    label: 'ScriptableObject',
    detail: 'Dados guardados em um arquivo do projeto',
    code: (name) => `using UnityEngine;

[CreateAssetMenu(fileName = "${name}", menuName = "Jogo/${name}")]
public class ${name} : ScriptableObject
{
}
`
  },
  {
    label: 'Gerenciador único',
    detail: 'Um só na cena, acessível de qualquer script',
    code: (name) => `using UnityEngine;

public class ${name} : MonoBehaviour
{
    public static ${name} Instance { get; private set; }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }

        Instance = this;
        DontDestroyOnLoad(gameObject);
    }
}
`
  },
  {
    label: 'Classe comum',
    detail: 'C# sem ligação com a cena',
    code: (name) => `public class ${name}
{
}
`
  }
]

async function createScript(code: Template['code']): Promise<void> {
  const picked = await call('dialog:save', 'Assets/NovoScript.cs')
  if (!picked) return
  const path = /\.cs$/i.test(picked) ? picked : `${picked}.cs`
  const name = basename(path).slice(0, -3)
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name))
    throw new Error('O nome do script só pode ter letras, números e _, e não pode começar com número.')
  await call('fs:create', path, false)
  await call('fs:write', path, code(name), 'utf8', null)
  await openFile(path)
}

export function newScript(): void {
  if (!get().unity) throw new Error('Abra a pasta de um projeto Unity para criar um script.')
  set({
    palette: {
      kind: 'pick',
      placeholder: 'Escolha o tipo de script',
      items: TEMPLATES.map(({ label, detail, code }) => ({ label, detail, run: () => attempt(() => createScript(code)) }))
    }
  })
}

// ---------------------------------------------------------------- telas

/** Desenha a tela do arquivo em uso. De um .uss, abre a tela que usa essa folha. */
export async function showScreen(): Promise<void> {
  const path = activeTab()?.path
  if (path && /\.uxml$/i.test(path)) return openScreen(path)
  if (path && !/\.[ut]ss$/i.test(path)) throw new Error('Abra um arquivo .uxml ou .uss para ver a tela.')
  const screens = (await projectScreens()).filter((s) => !path || s.uses.has(path))
  if (!screens.length) throw new Error(path ? `Nenhum .uxml do projeto usa ${basename(path)}.` : 'Não encontrei nenhum .uxml nesta pasta.')
  if (path && screens.length === 1) return openScreen(screens[0].path)
  set({
    palette: {
      kind: 'pick',
      placeholder: 'Escolha a tela',
      items: screens.map((s) => ({ label: basename(s.path), detail: relative(s.path), run: () => openScreen(s.path) }))
    }
  })
}

// ---------------------------------------------------------------- mensagens do Unity

/** Métodos que o Unity chama sozinho: nome, parâmetros e quando acontecem. */
const MESSAGES: [string, string, string][] = [
  ['Awake', '', 'Quando o objeto é criado, antes de todos os Start.'],
  ['Start', '', 'Uma vez, antes do primeiro quadro.'],
  ['Update', '', 'A cada quadro.'],
  ['FixedUpdate', '', 'Em intervalos fixos. Use para física.'],
  ['LateUpdate', '', 'A cada quadro, depois de todos os Update. Bom para câmeras.'],
  ['OnEnable', '', 'Quando o componente é ligado.'],
  ['OnDisable', '', 'Quando o componente é desligado.'],
  ['OnDestroy', '', 'Quando o objeto é destruído.'],
  ['OnValidate', '', 'No editor, quando um valor muda no Inspector.'],
  ['Reset', '', 'No editor, quando o componente é adicionado.'],
  ['OnCollisionEnter', 'Collision collision', 'Quando começa a encostar em outro colisor.'],
  ['OnCollisionStay', 'Collision collision', 'Enquanto encosta em outro colisor.'],
  ['OnCollisionExit', 'Collision collision', 'Quando deixa de encostar em outro colisor.'],
  ['OnTriggerEnter', 'Collider other', 'Quando algo entra no gatilho.'],
  ['OnTriggerStay', 'Collider other', 'Enquanto algo está no gatilho.'],
  ['OnTriggerExit', 'Collider other', 'Quando algo sai do gatilho.'],
  ['OnCollisionEnter2D', 'Collision2D collision', 'Em 2D, quando começa a encostar em outro colisor.'],
  ['OnCollisionExit2D', 'Collision2D collision', 'Em 2D, quando deixa de encostar.'],
  ['OnTriggerEnter2D', 'Collider2D other', 'Em 2D, quando algo entra no gatilho.'],
  ['OnTriggerExit2D', 'Collider2D other', 'Em 2D, quando algo sai do gatilho.'],
  ['OnMouseDown', '', 'Quando clicam no objeto.'],
  ['OnDrawGizmos', '', 'No editor, para desenhar ajudas na cena.'],
  ['OnDrawGizmosSelected', '', 'No editor, para desenhar ajudas só com o objeto selecionado.'],
  ['OnApplicationPause', 'bool paused', 'Quando o jogo vai para segundo plano ou volta.'],
  ['OnApplicationQuit', '', 'Antes de o jogo fechar.']
]

/** Diz se o texto termina direto no corpo de uma classe, e não dentro de um método. */
function inClassBody(text: string): boolean {
  const clean = text.replace(/\/\/.*|\/\*[\s\S]*?\*\/|@"(?:[^"]|"")*"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'/g, ' ')
  const blocks: boolean[] = []
  let start = 0
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i]
    if (!'{};'.includes(char)) continue
    if (char === '{') blocks.push(/\bclass\s+[\p{L}_]/u.test(clean.slice(start, i)))
    else if (char === '}') blocks.pop()
    start = i + 1
  }
  return blocks.at(-1) ?? false
}

export function connectUnity(): void {
  window.pearl.on('unity:logs', addLogs)
  monaco.languages.registerCompletionItemProvider('csharp', {
    provideCompletionItems(model, position) {
      if (!get().unity) return null
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1)
      const typed = /^\s*((?:(?:private|public|protected)\s+)?(?:void\s+)?)(\w*)$/.exec(before)
      if (!typed || !inClassBody(model.getValueInRange(new monaco.Range(1, 1, position.lineNumber, 1)))) return null
      const [, prefix, word] = typed
      const access = /^(public|protected)/.exec(prefix)?.[1] ?? 'private'
      const range = new monaco.Range(position.lineNumber, position.column - prefix.length - word.length, position.lineNumber, position.column)
      return {
        suggestions: MESSAGES.map(([name, parameters, documentation]) => ({
          label: { label: name, description: 'Unity' },
          kind: monaco.languages.CompletionItemKind.Event,
          detail: `void ${name}(${parameters})`,
          documentation,
          filterText: prefix + name,
          insertText: `${access} void ${name}(${parameters})\n{\n\t$0\n}`,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range
        }))
      }
    }
  })
}
