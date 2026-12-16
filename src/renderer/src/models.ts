import { languageOf, monaco } from './monaco'
import { call, canonical } from './store'

// O Monaco só mostra trechos de arquivos que tenham um modelo. Definições e referências apontam
// para arquivos fechados, então eles são carregados aqui só para consulta, sem virar aba.

const LIMIT = 300
const reference = new Map<string, monaco.editor.ITextModel>()

export const pathOf = (uri: monaco.Uri): string => canonical(uri.fsPath)
export const isReference = (model: monaco.editor.ITextModel): boolean => reference.get(model.uri.toString()) === model

/** Libera o modelo de consulta, por exemplo quando o arquivo vai ser aberto de verdade. */
export function releaseReference(uri: monaco.Uri): void {
  const key = uri.toString()
  const model = reference.get(key)
  reference.delete(key)
  model?.dispose()
}

async function load(uri: monaco.Uri): Promise<void> {
  const file = await call('fs:read', pathOf(uri))
  if (file.kind !== 'text' || monaco.editor.getModel(uri)) return
  // "plaintext" na criação evita que outros recursos tratem o modelo como um arquivo aberto.
  const model = monaco.editor.createModel(file.text, 'plaintext', uri)
  reference.set(uri.toString(), model)
  monaco.editor.setModelLanguage(model, languageOf(pathOf(uri)))
}

/** Garante que os arquivos possam ser exibidos e devolve quais deles realmente podem. */
export async function ensureModels(uris: monaco.Uri[]): Promise<Set<string>> {
  const wanted = new Map(uris.filter((u) => u.scheme === 'file').map((u) => [u.toString(), u]))
  const missing = [...wanted.values()].filter((u) => !monaco.editor.getModel(u)).slice(0, LIMIT)

  // Descarta os mais antigos, nunca os que esta consulta vai mostrar.
  for (const [key, model] of reference) {
    if (reference.size + missing.length <= LIMIT) break
    if (!wanted.has(key)) releaseReference(model.uri)
  }
  await Promise.all(missing.map((uri) => load(uri).catch(() => {})))
  return new Set([...wanted].filter(([, uri]) => monaco.editor.getModel(uri)).map(([key]) => key))
}
