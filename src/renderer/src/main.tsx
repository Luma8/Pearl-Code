import type { FileTarget } from '../../shared/types'
import { setupMonaco } from './monaco'
import '@fontsource-variable/geist'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/400-italic.css'
import '@fontsource/jetbrains-mono/700.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { installKeybindings } from './commands'
import { confirmDiscard, connectEditors, openFile } from './editor'
import { attempt, call, canonical, get, notify, set } from './store'
import { connectLanguageServers } from './lsp'
import { connectRoblox } from './roblox'
import { connectTerminals } from './terminals'
import { paintInterface } from './themes'
import { watchScreenFiles } from './uitk/files'
import { connectUiToolkit } from './uitk/language'
import { connectMarks } from './review/marks'
import { connectUnity } from './unity'
import { loadFolder, trackSession, watchDisk } from './workspace'
import './styles.css'

async function openTargets(files: FileTarget[]): Promise<void> {
  for (const { path, at } of files) await openFile(path, { at })
}

async function start(): Promise<void> {
  const { folder, files, ...initial } = await call('app:init')
  set({ ...initial, root: folder && canonical(folder) })
  paintInterface(initial.settings['workbench.theme'])
  document.documentElement.dataset.platform = initial.platform

  // Monaco mede a largura das letras ao iniciar; a fonte precisa estar pronta.
  await Promise.all([setupMonaco(initial.settings['workbench.theme']), document.fonts.load('14px "JetBrains Mono"'), document.fonts.load('13px "Geist Variable"')])

  connectEditors()
  connectMarks()
  connectTerminals()
  connectLanguageServers()
  connectRoblox()
  connectUnity()
  connectUiToolkit()
  watchScreenFiles()
  watchDisk()
  trackSession()
  installKeybindings()
  window.pearl.on('settings:changed', (settings) => set({ settings }))
  window.pearl.on('app:busy', (busy) => set({ busy }))
  window.pearl.on('settings:invalid', (message) => notify(message, 'error'))
  window.pearl.on('app:openFiles', (files) => attempt(() => openTargets(files)))
  window.pearl.on('app:closeRequest', () =>
    attempt(async () => {
      if (await confirmDiscard(get().tabs)) await call('app:confirmClose')
    })
  )

  createRoot(document.getElementById('root')!).render(<App />)
  // Espera o editor ser montado antes de restaurar as abas.
  requestAnimationFrame(() =>
    attempt(async () => {
      await loadFolder()
      await openTargets(files)
    })
  )
}

start().catch((error: Error) => {
  document.getElementById('root')!.textContent = `O Pearl Code não conseguiu iniciar: ${error.message}`
})
