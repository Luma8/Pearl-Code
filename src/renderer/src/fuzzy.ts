const fold = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const isBoundary = (text: string, i: number): boolean =>
  i === 0 || /[\\/._\-\s]/.test(text[i - 1]) || (/[a-z]/.test(text[i - 1]) && /[A-Z]/.test(text[i]))

/**
 * Combinação aproximada: as letras precisam aparecer na ordem. Vale mais quando formam
 * sequências, começam palavras ou caem no nome do arquivo em vez da pasta.
 */
export function fuzzy(query: string, text: string): { score: number; hits: number[] } | null {
  const folded = fold(text)
  // Acentos compostos mudariam os índices; nesse caso compara só sem diferenciar maiúsculas.
  const haystack = folded.length === text.length ? folded : text.toLowerCase()
  const needle = fold(query).replace(/\s+/g, '').replace(/\//g, text.includes('\\') ? '\\' : '/')
  if (!needle) return { score: 0, hits: [] }

  const nameStart = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1
  const whole = haystack.indexOf(needle, nameStart)
  if (whole !== -1) {
    const hits = [...needle].map((_, i) => whole + i)
    return { score: 1000 + (whole === nameStart ? 200 : isBoundary(text, whole) ? 100 : 0) - text.length, hits }
  }
  return scan(needle, haystack, text, nameStart) ?? scan(needle, haystack, text, 0)
}

function scan(needle: string, haystack: string, text: string, from: number): { score: number; hits: number[] } | null {
  const hits: number[] = []
  let score = from > 0 ? 300 : 0
  let at = from
  for (const char of needle) {
    let found = haystack.indexOf(char, at)
    if (found === -1) return null
    // Prefere um começo de palavra próximo à primeira ocorrência solta.
    if (found !== at || !hits.length)
      for (let i = found; i !== -1 && i < found + 24; i = haystack.indexOf(char, i + 1))
        if (isBoundary(text, i) && haystack.indexOf(needle.slice(hits.length + 1, hits.length + 2), i + 1) !== -1) {
          found = i
          break
        }
    score += hits.length && found === at ? 15 : 0
    score += isBoundary(text, found) ? 12 : 0
    score -= Math.min(found - at, 10)
    hits.push(found)
    at = found + 1
  }
  return { score: score - text.length / 10, hits }
}
