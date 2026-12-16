import type { Encoding } from '../shared/types'

const cp1252 = new TextDecoder('windows-1252')
const cp1252Bytes = new Map<string, number>()
for (let byte = 0; byte < 256; byte++) cp1252Bytes.set(cp1252.decode(Uint8Array.of(byte)), byte)

/** Devolve null quando o conteúdo é binário. */
export function decode(buffer: Buffer): { text: string; encoding: Encoding } | null {
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf)
    return { text: buffer.toString('utf8', 3), encoding: 'utf8bom' }
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: buffer.toString('utf16le', 2), encoding: 'utf16le' }
  if (buffer[0] === 0xfe && buffer[1] === 0xff)
    return { text: new TextDecoder('utf-16be').decode(buffer.subarray(2)), encoding: 'utf16be' }
  if (buffer.subarray(0, 8192).includes(0)) return null
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer), encoding: 'utf8' }
  } catch {
    // Arquivos antigos do Windows em português costumam estar em Windows-1252.
    return { text: cp1252.decode(buffer), encoding: 'windows1252' }
  }
}

/** Grava na codificação original; passa para UTF-8 se algum caractere não couber em Windows-1252. */
export function encode(text: string, encoding: Encoding): { buffer: Buffer; encoding: Encoding } {
  switch (encoding) {
    case 'utf8bom':
      return { buffer: Buffer.from('﻿' + text, 'utf8'), encoding }
    case 'utf16le':
      return { buffer: Buffer.from('﻿' + text, 'utf16le'), encoding }
    case 'utf16be':
      return { buffer: Buffer.from('﻿' + text, 'utf16le').swap16(), encoding }
    case 'windows1252': {
      const bytes = Buffer.alloc(text.length)
      for (let i = 0; i < text.length; i++) {
        const byte = cp1252Bytes.get(text[i])
        if (byte === undefined) return { buffer: Buffer.from(text, 'utf8'), encoding: 'utf8' }
        bytes[i] = byte
      }
      return { buffer: bytes, encoding }
    }
    default:
      return { buffer: Buffer.from(text, 'utf8'), encoding: 'utf8' }
  }
}
