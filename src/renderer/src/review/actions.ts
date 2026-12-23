// Aceitar e desfazer um trecho, tanto pela margem do editor quanto pela tela de revisão.
import { create } from 'zustand'
import { openModel, save } from '../editor'
import { monaco } from '../monaco'
import { basename, call, canonical, get, isInside } from '../store'
import { refreshGit } from '../workspace'
import { acceptIn, linesOf, undoIn, type Hunk } from './hunks'

export interface Versions {
  path: string
  rel: string
  /** Como está no índice do Git. */
  before: string
  /** Como está no editor ou no disco. */
  after: string
}

/** O último trecho desfeito pela revisão, para poder voltar atrás mesmo com o arquivo fechado. */
export const useLastUndo = create<{ last: { path: string; from: string; to: string } | null }>(() => ({ last: null }))

/** Caminho dentro do repositório, com "/". */
export function relOf(path: string): string | null {
  const repo = get().git && canonical(get().git!.repo)
  return repo && path !== repo && isInside(path, repo) ? path.slice(repo.replace(/[\\/]$/, '').length + 1).replaceAll('\\', '/') : null
}

const same = (a: string, b: string): boolean => a === b || linesOf(a).join('\n') === linesOf(b).join('\n')
const changed = (path: string): Error => new Error(`${basename(path)} mudou enquanto você olhava. Confira de novo.`)

/** Prepara só este trecho para o commit. O arquivo no disco não muda. */
export async function acceptHunk({ rel, before, after }: Versions, hunk: Hunk): Promise<void> {
  await call('git:stageText', rel, acceptIn(before, after, hunk), before)
  await refreshGit()
}

/** Troca só as linhas do trecho, para o cursor e o Ctrl+Z do arquivo aberto continuarem valendo. */
export function undoInModel(model: monaco.editor.ITextModel, before: string, hunk: Hunk): void {
  if (get().reading) throw new Error('O modo leitura está ativo. Pressione F9 para editar.')
  const old = linesOf(before).slice(hunk.oldStart, hunk.oldStart + hunk.oldCount)
  const { newStart: start, newCount: count } = hunk
  const total = model.getLineCount()
  const eol = model.getEOL()
  let range: monaco.Range
  let text = old.join(eol)
  if (old.length && count) range = new monaco.Range(start + 1, 1, start + count, model.getLineMaxColumn(start + count))
  else if (old.length && start < total) {
    range = new monaco.Range(start + 1, 1, start + 1, 1)
    text += eol
  } else if (old.length) {
    range = new monaco.Range(total, model.getLineMaxColumn(total), total, model.getLineMaxColumn(total))
    text = eol + text
  } else if (start + count < total) range = new monaco.Range(start + 1, 1, start + count + 1, 1)
  else if (start > 0) range = new monaco.Range(start, model.getLineMaxColumn(start), total, model.getLineMaxColumn(total))
  else range = model.getFullModelRange()
  model.pushStackElement()
  model.pushEditOperations([], [{ range, text }], () => null)
  model.pushStackElement()
}

/** Escreve no arquivo aberto ou, se estiver fechado, direto no disco. */
async function rewrite(path: string, expected: string, text: string, edit?: (model: monaco.editor.ITextModel) => void): Promise<void> {
  const model = openModel(path)
  if (model) {
    if (get().reading) throw new Error('O modo leitura está ativo. Pressione F9 para editar.')
    if (!same(model.getValue(), expected)) throw changed(path)
    const dirty = get().tabs.find((t) => t.id === path)?.dirty
    if (edit) edit(model)
    else {
      model.pushStackElement()
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null)
      model.pushStackElement()
    }
    // Se já havia algo por salvar, salvar agora gravaria também o que a pessoa não pediu.
    if (!dirty) await save(path, { auto: true })
    return
  }
  const file = await call('fs:read', path)
  if (file.kind !== 'text' || file.text !== expected) throw changed(path)
  const result = await call('fs:write', path, text, file.encoding, file.mtime)
  if (result.status === 'conflict') throw changed(path)
}

/** Devolve o trecho ao que era. */
export async function undoHunk({ path, before, after }: Versions, hunk: Hunk): Promise<void> {
  const text = undoIn(before, after, hunk)
  await rewrite(path, after, text, (model) => undoInModel(model, before, hunk))
  useLastUndo.setState({ last: { path, from: text, to: after } })
  await refreshGit()
}

export async function redoLast(): Promise<void> {
  const { last } = useLastUndo.getState()
  if (!last) return
  await rewrite(last.path, last.from, last.to)
  useLastUndo.setState({ last: null })
  await refreshGit()
}
