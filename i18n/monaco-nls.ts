import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const CALL = /localize2?\((\d+), *("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g
const ID = 'virtual:monaco-pt-br'

/** Monta a lista de mensagens do Monaco em português, na ordem que a versão instalada espera. */
function messages(): (string | null)[] {
  const translations: Record<string, string> = JSON.parse(readFileSync('i18n/monaco.pt-br.json', 'utf8'))
  const root = 'node_modules/monaco-editor/esm/vs'
  const result: (string | null)[] = []
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.js') || file.startsWith('nls')) continue
    for (const [, index, literal] of readFileSync(join(root, file), 'utf8').matchAll(CALL)) {
      const english = literal.slice(1, -1).replace(/\\(n|.)/g, (_, char) => (char === 'n' ? '\n' : char))
      result[Number(index)] = translations[english] ?? null
    }
  }
  return Array.from(result, (message) => message ?? null)
}

export const monacoPortuguese = (): Plugin => ({
  name: 'monaco-pt-br',
  resolveId: (id) => (id === ID ? `\0${ID}` : null),
  load: (id) => (id === `\0${ID}` ? `globalThis._VSCODE_NLS_MESSAGES = ${JSON.stringify(messages())}` : null)
})
