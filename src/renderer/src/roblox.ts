import { monaco } from './monaco'
import { call, get, notify, set } from './store'
import { openFolder } from './workspace'

/** Procura o projeto do Rojo na pasta aberta. Com ele, arquivos .lua também são tratados como Luau. */
export async function detectProject(): Promise<void> {
  const { root } = get()
  const project = root ? await call('roblox:project').catch(() => null) : null
  if (root === get().root) set((s) => ({ rojo: { ...s.rojo, project } }))
}

export async function toggleSync(): Promise<void> {
  const { project, address, starting } = get().rojo
  if (starting) return
  if (address) {
    await call('rojo:stop')
    set((s) => ({ rojo: { ...s.rojo, address: null } }))
    return notify('Sincronização com o Roblox Studio desligada.')
  }
  if (!project) throw new Error('Esta pasta não tem um projeto do Rojo. Use "Roblox: novo projeto…" para criar um.')
  const { root } = get()
  set((s) => ({ rojo: { ...s.rojo, starting: true } }))
  try {
    const started = await call('rojo:start')
    if (root !== get().root) return
    set((s) => ({ rojo: { ...s.rojo, address: started } }))
    notify(`Sincronização ligada em ${started}. No Roblox Studio, abra o plugin do Rojo e clique em Connect.`)
  } finally {
    set((s) => ({ rojo: { ...s.rojo, starting: false } }))
  }
}

export async function installPlugin(): Promise<void> {
  const detail = 'O plugin do Rojo será copiado para a pasta de plugins do seu Roblox Studio. É ele que recebe os arquivos do Pearl Code.'
  if ((await call('dialog:confirm', 'Instalar o plugin do Rojo no Roblox Studio?', detail, ['Instalar', 'Cancelar'])) !== 0) return
  await call('roblox:installPlugin')
  notify('Plugin instalado. Se o Roblox Studio estiver aberto, feche e abra de novo.')
}

export async function newProject(): Promise<void> {
  const dir = await call('dialog:folder')
  if (!dir) return
  await call('roblox:create', dir)
  await openFolder(dir)
}

export function connectRoblox(): void {
  window.pearl.on('rojo:stopped', (error) => {
    set((s) => ({ rojo: { ...s.rojo, address: null } }))
    notify(`A sincronização com o Roblox Studio parou: ${error}`, 'error')
  })
  monaco.languages.registerDocumentFormattingEditProvider(['luau', 'lua'], {
    displayName: 'StyLua',
    async provideDocumentFormattingEdits(model, options) {
      try {
        const text = await call('roblox:format', model.uri.fsPath, model.getValue(), options.tabSize, options.insertSpaces)
        return [{ range: model.getFullModelRange(), text }]
      } catch (error) {
        notify((error as Error).message, 'error')
        return null
      }
    }
  })
}
