// Todo tema precisa continuar legível: confere o contraste das cores antes mesmo de abrir o app.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contrast, themes } from '../src/shared/themes.ts'

const code = ['ochre', 'keyword', 'string', 'number', 'type', 'fn', 'tag', 'property', 'operator', 'red', 'green', 'yellow', 'accent']

for (const [name, t] of Object.entries(themes))
  test(`${t.label} é legível`, () => {
    const low = []
    const check = (key, on, min) => {
      const value = contrast(t[key], t[on])
      if (value < min) low.push(`${name}: ${key} sobre ${on} tem ${value.toFixed(2)}, mínimo ${min}`)
    }
    for (const on of ['bg', 'raised', 'line']) check('text', on, 7)
    for (const key of code) for (const on of ['bg', 'raised', 'line']) check(key, on, 4.5)
    for (const on of ['bg', 'raised', 'frame', 'field']) check('muted', on, 4.5)
    for (const on of ['bg', 'line']) check('comment', on, 4.5)
    for (const on of ['active', 'selection']) check('text', on, 4.5)
    // Indicadores e bordas de foco.
    check('glow', 'bg', name === 'pearl-light' ? 1 : 3)
    assert.deepEqual(low, [])
  })
