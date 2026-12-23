// Diferenças por linha entre dois textos. Só contas: nada aqui conhece o editor nem o Git.

/** Um trecho diferente. As linhas contam a partir de zero; uma contagem zero é só inclusão ou só remoção. */
export interface Hunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
}

/** Linhas sem o fim de linha: trocar LF por CRLF não conta como mudança, como no Git do Windows. */
export const linesOf = (text: string): string[] => text.split(/\r\n|\n|\r/)

/** Acima disto os textos são tão diferentes que comparar linha a linha não ajuda, e travaria a interface. */
const MAX_EDITS = 1500

/** Algoritmo de Myers: o menor conjunto de linhas incluídas e removidas. */
export function diffLines(before: string[], after: string[]): Hunk[] {
  let start = 0
  let endA = before.length
  let endB = after.length
  while (start < endA && start < endB && before[start] === after[start]) start++
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) {
    endA--
    endB--
  }
  const n = endA - start
  const m = endB - start
  if (!n && !m) return []
  const whole: Hunk = { oldStart: start, oldCount: n, newStart: start, newCount: m }
  if (!n || !m) return [whole]

  const limit = Math.min(n + m, MAX_EDITS)
  const offset = limit + 1
  const reach = new Int32Array(2 * limit + 3)
  const trace: Int32Array[] = []
  let edits = -1
  search: for (let d = 0; d <= limit; d++) {
    trace.push(reach.slice(offset - d - 1, offset + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1]) ? reach[offset + k + 1] : reach[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && before[start + x] === after[start + y]) {
        x++
        y++
      }
      reach[offset + k] = x
      if (x >= n && y >= m) {
        edits = d
        break search
      }
    }
  }
  if (edits < 0) return [whole]

  // Volta pelo caminho encontrado, juntando as edições vizinhas em um trecho só.
  const hunks: Hunk[] = []
  let x = n
  let y = m
  for (let d = edits; d > 0; d--) {
    const row = trace[d]
    const at = (k: number): number => row[k + d + 1]
    const k = x - y
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1))
    const fromX = down ? at(k + 1) : at(k - 1)
    const fromY = fromX - (down ? k + 1 : k - 1)
    const last = hunks[0]
    const oldStart = start + fromX
    const newStart = start + fromY
    const added = down ? 1 : 0
    if (last && last.oldStart === oldStart + 1 - added && last.newStart === newStart + added) {
      last.oldStart = oldStart
      last.newStart = newStart
      last.oldCount += 1 - added
      last.newCount += added
    } else hunks.unshift({ oldStart, oldCount: 1 - added, newStart, newCount: added })
    x = fromX
    y = fromY
  }
  return hunks
}

/** Troca linhas de um texto sem mexer no fim de linha das outras. */
function replaceLines(text: string, start: number, count: number, lines: string[]): string {
  const pieces = text.split(/(\r\n|\n|\r)/)
  const parts: [line: string, end: string][] = []
  for (let i = 0; i < pieces.length; i += 2) parts.push([pieces[i], pieces[i + 1] ?? ''])
  const eol = pieces[1] ?? '\n'
  parts.splice(start, count, ...lines.map((line): [string, string] => [line, eol]))
  return parts.map(([line, end], i) => line + (i === parts.length - 1 ? '' : end || eol)).join('')
}

/** O texto antigo já com este trecho novo: é o que "Aceitar" grava no índice do Git. */
export const acceptIn = (before: string, after: string, h: Hunk): string =>
  replaceLines(before, h.oldStart, h.oldCount, linesOf(after).slice(h.newStart, h.newStart + h.newCount))

/** O texto novo com este trecho de volta ao que era. */
export const undoIn = (before: string, after: string, h: Hunk): string =>
  replaceLines(after, h.newStart, h.newCount, linesOf(before).slice(h.oldStart, h.oldStart + h.oldCount))

/** Trechos próximos aparecem juntos, com algumas linhas iguais em volta. */
export function blocksOf(hunks: Hunk[], total: number, around = 3): { from: number; to: number; hunks: Hunk[] }[] {
  const blocks: { from: number; to: number; hunks: Hunk[] }[] = []
  for (const h of hunks) {
    const from = Math.max(0, h.newStart - around)
    const to = Math.min(total, h.newStart + h.newCount + around)
    const last = blocks.at(-1)
    if (last && from <= last.to) {
      last.to = to
      last.hunks.push(h)
    } else blocks.push({ from, to, hunks: [h] })
  }
  return blocks
}
