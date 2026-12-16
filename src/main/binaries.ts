import { createRequire } from 'node:module'

/** Acha um arquivo de um pacote; programas externos não conseguem ler de dentro do app.asar. */
export const packageFile = (path: string): string =>
  createRequire(__filename).resolve(path).replace('app.asar', 'app.asar.unpacked')

export const platform = `${process.platform}-${process.arch}`
export const exe = (name: string): string => (process.platform === 'win32' ? `${name}.exe` : name)
