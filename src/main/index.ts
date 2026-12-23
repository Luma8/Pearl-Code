import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, type WebContents } from 'electron'
import type { ChildProcess } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { themeOf, type ThemeName } from '../shared/themes'
import type { Events, FileTarget, Requests, Settings } from '../shared/types'
import { findClaude, launchOf } from './claude'
import * as csharp from './csharp'
import { decode } from './encoding'
import * as files from './files'
import * as git from './git'
import { LanguageServers } from './lsp'
import * as roblox from './roblox'
import * as unity from './unity'
import { listFiles, search } from './search'
import {
  adoptOldProfile,
  ensureSettingsFile,
  getSettings,
  getState,
  loadSettings,
  rememberFolder,
  setSettings,
  settingsPath,
  updateState
} from './store'
import { Terminals } from './terminal'

const DEV_URL = (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) || undefined
const APP_ORIGIN = 'app://pearl-code'

// Sem isto o Windows procuraria git.exe e python.exe primeiro dentro da pasta aberta,
// e um projeto baixado poderia executar o próprio programa.
process.env.NoDefaultCurrentDirectoryInExePath = '1'

/** Cada janela tem a própria pasta, terminais e busca. */
interface Session {
  win: BrowserWindow
  root: string | null
  /** A pasta aberta é um projeto Unity. */
  unity: boolean
  initialFiles: FileTarget[]
  stopWatching: () => void
  search: ChildProcess | null
  terminals: Terminals
  languages: LanguageServers
  rojo: roblox.RojoServer
  unityConsole: unity.UnityConsole
  canClose: boolean
}
const sessions = new Map<number, Session>()

function emit<K extends keyof Events>(target: WebContents, channel: K, payload: Events[K]): void {
  if (!target.isDestroyed()) target.send('pearl', channel, payload)
}

function applyTitleBar(win: BrowserWindow, name: ThemeName): void {
  const theme = themeOf(name)
  win.setBackgroundColor(theme.bg)
  if (process.platform === 'win32') win.setTitleBarOverlay({ color: theme.frame, symbolColor: theme.muted, height: 44 })
}

function broadcastSettings(settings: Settings): void {
  for (const { win } of sessions.values()) {
    applyTitleBar(win, settings['workbench.theme'])
    emit(win.webContents, 'settings:changed', settings)
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function openRoot(s: Session, path: string): string {
  const root = resolve(path)
  if (!isDir(root)) throw new Error('A pasta não existe mais.')
  s.stopWatching()
  s.rojo.stop()
  s.unityConsole.stop()
  s.root = root
  s.unity = unity.isProject(root)
  if (s.unity) void unity.announce(root).catch(() => {})
  s.stopWatching = files.watchFolder(root, s.unity, (change) => emit(s.win.webContents, 'fs:changed', change))
  rememberFolder(root)
  return root
}

function createWindow(folder: string | null, initialFiles: FileTarget[] = []): void {
  const { bounds } = getState()
  const offset = sessions.size * 28
  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined && bounds.y !== undefined ? { x: bounds.x + offset, y: bounds.y + offset } : {}),
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: 'Pearl Code',
    titleBarStyle: 'hidden',
    ...(process.platform === 'win32' ? { titleBarOverlay: true } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  applyTitleBar(win, getSettings()['workbench.theme'])

  const id = win.webContents.id
  const s: Session = {
    win,
    root: null,
    unity: false,
    initialFiles,
    stopWatching: () => {},
    search: null,
    terminals: new Terminals(
      (term, data) => emit(win.webContents, 'term:data', { id: term, data }),
      (term, code) => emit(win.webContents, 'term:exit', { id: term, code })
    ),
    languages: new LanguageServers(
      (server, message) => emit(win.webContents, 'lsp:message', { id: server, message }),
      (server) => emit(win.webContents, 'lsp:exit', server)
    ),
    rojo: new roblox.RojoServer((error) => error && emit(win.webContents, 'rojo:stopped', error)),
    unityConsole: new unity.UnityConsole((logs) => emit(win.webContents, 'unity:logs', logs)),
    canClose: false
  }
  sessions.set(id, s)
  if (folder) {
    try {
      openRoot(s, folder)
    } catch {
      // A última pasta pode ter sido apagada; abre na tela inicial.
    }
  }

  // O aviso de que a página está pronta se perde se ela recarregar logo no começo, como o Vite faz no
  // desenvolvimento. Sem o limite de tempo, o app ficaria aberto sem nenhuma janela à vista.
  const reveal = (): void => {
    clearTimeout(late)
    if (!win.isDestroyed() && !win.isVisible()) bounds.maximized ? win.maximize() : win.show()
  }
  const late = setTimeout(reveal, 3000)
  win.once('ready-to-show', reveal)
  win.once('closed', () => clearTimeout(late))
  win.on('focus', () => emit(win.webContents, 'app:focus', null))
  win.webContents.on('render-process-gone', () => (s.canClose = true))
  win.webContents.on('did-fail-load', () => (s.canClose = true))
  win.on('close', (event) => {
    updateState({ bounds: { ...win.getNormalBounds(), maximized: win.isMaximized() } })
    if (s.canClose) return
    event.preventDefault()
    emit(win.webContents, 'app:closeRequest', null)
  })
  win.on('closed', () => {
    s.stopWatching()
    s.search?.kill()
    s.terminals.killAll()
    s.languages.stopAll()
    s.rojo.stop()
    s.unityConsole.stop()
    sessions.delete(id)
  })

  // Links abrem no navegador do sistema; a janela nunca sai do Pearl Code.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  void win.loadURL(DEV_URL ?? `${APP_ORIGIN}/index.html`)
}

type Handlers = {
  [K in keyof Requests]: (
    s: Session,
    ...args: Parameters<Requests[K]>
  ) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>>
}

const needRoot = (s: Session): string => {
  if (!s.root) throw new Error('Nenhuma pasta aberta.')
  return s.root
}

const pick = async (s: Session, kind: 'openDirectory' | 'openFile'): Promise<string | null> => {
  const result = await dialog.showOpenDialog(s.win, { properties: [kind], defaultPath: s.root ?? undefined })
  return result.canceled ? null : result.filePaths[0]
}

/** Mostra uma tarefa demorada na barra de status enquanto ela roda. */
async function busy<T>(s: Session, label: string, task: Promise<T>): Promise<T> {
  emit(s.win.webContents, 'app:busy', label)
  try {
    return await task
  } finally {
    emit(s.win.webContents, 'app:busy', null)
  }
}

/** Pastas em que a pessoa recusou o C# nesta execução. */
const declined = new Set<string>()
/** Aceito para arquivos avulsos, sem pasta aberta: vale só até fechar o app. */
let looseAllowed = false

/**
 * Para entender um projeto C#, o servidor executa as regras de compilação dele, e um projeto baixado
 * pode trazer qualquer coisa ali. Por isso só roda nas pastas em que a pessoa disse que confia.
 */
async function enableCsharp(s: Session): Promise<boolean> {
  const { root } = s
  const key = root ?? ''
  if (declined.has(key)) return false
  const trusted = root ? getState().trusted.includes(root) : looseAllowed
  const installed = csharp.isInstalled()
  if (!trusted || !installed) {
    const detail = [
      !trusted && 'Entender um projeto C# executa as regras de compilação dele. Ative só se você confia em quem o criou.',
      !installed &&
        `Será baixado o servidor de C# da Microsoft (${csharp.DOWNLOAD_SIZE}, pelo NuGet, licença MIT). É uma versão de pré-lançamento.`
    ].filter(Boolean)
    const { response } = await dialog.showMessageBox(s.win, {
      type: 'question',
      title: 'Pearl Code',
      message: root ? `Ativar sugestões e erros de C# em "${basename(root)}"?` : 'Ativar sugestões e erros de C#?',
      detail: detail.join('\n\n'),
      buttons: ['Ativar', 'Agora não'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (response !== 0) {
      declined.add(key)
      return false
    }
  }
  await csharp.checkSdk()
  if (!installed) await busy(s, 'Baixando o suporte a C#…', csharp.install())
  if (!root) looseAllowed = true
  else if (!trusted) updateState({ trusted: [...getState().trusted, root] })
  return true
}

const handlers: Handlers = {
  'app:init': (s) => ({
    folder: s.root,
    files: s.initialFiles,
    recent: getState().recent,
    settings: getSettings(),
    settingsPath: settingsPath(),
    platform: process.platform,
    version: app.getVersion()
  }),
  'app:openFolder': openRoot,
  'app:closeFolder': (s) => {
    s.stopWatching()
    s.stopWatching = () => {}
    s.rojo.stop()
    s.unityConsole.stop()
    s.root = null
    s.unity = false
    updateState({ lastFolder: null })
  },
  'app:newWindow': () => createWindow(null),
  'app:recent': () => getState().recent,
  'app:closeWindow': (s) => s.win.close(),
  'app:confirmClose': (s) => {
    s.canClose = true
    s.win.close()
  },
  'app:devtools': (s) => s.win.webContents.toggleDevTools(),
  'dialog:folder': (s) => pick(s, 'openDirectory'),
  'dialog:file': (s) => pick(s, 'openFile'),
  'dialog:save': async (s, defaultPath) => {
    const result = await dialog.showSaveDialog(s.win, {
      defaultPath: s.root ? resolve(s.root, defaultPath) : defaultPath
    })
    return result.canceled ? null : result.filePath
  },
  'dialog:confirm': async (s, message, detail, buttons) => {
    const result = await dialog.showMessageBox(s.win, {
      type: 'warning',
      title: 'Pearl Code',
      message,
      detail,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true
    })
    return result.response
  },
  'fs:readDir': (s, path) => files.readDir(path, s.unity ? s.root : null),
  'fs:read': (_, path) => files.readContent(path),
  'fs:write': async (_, path, text, encoding, expected) => {
    const result = await files.writeContent(path, text, encoding, expected)
    if (result.status === 'ok' && path === settingsPath()) {
      try {
        broadcastSettings(loadSettings())
      } catch {
        for (const { win } of sessions.values())
          emit(
            win.webContents,
            'settings:invalid',
            'O settings.json tem um erro de sintaxe; as mudanças não foram aplicadas.'
          )
      }
    }
    return result
  },
  'fs:mtime': (_, path) => files.mtime(path),
  'fs:create': async (s, path, dir) => {
    await files.create(path, dir)
    if (s.unity) await unity.scriptMoved(needRoot(s), null, path).catch(() => {})
  },
  'fs:rename': async (s, from, to) => {
    if (!s.unity) return files.move(from, to)
    await files.moveWithMeta(from, to)
    await unity.scriptMoved(needRoot(s), from, to).catch(() => {})
  },
  'fs:trash': async (s, path) => {
    await shell.trashItem(path)
    if (s.unity && existsSync(`${path}.meta`)) await shell.trashItem(`${path}.meta`)
  },
  'fs:reveal': (_, path) => shell.showItemInFolder(path),
  'fs:listFiles': (s) => listFiles(needRoot(s), s.unity),
  'search:run': (s, options) => {
    s.search?.kill()
    const { child, result } = search(needRoot(s), s.unity, options)
    s.search = child
    return result
  },
  'search:cancel': (s) => void s.search?.kill(),
  'git:status': (s) => (s.root ? git.status(s.root) : null),
  'git:init': async (s) => void (await git.init(needRoot(s))),
  'git:stage': (s, rels) => git.stage(needRoot(s), rels),
  'git:unstage': (s, rels) => git.unstage(needRoot(s), rels),
  'git:discard': (s, changes) => git.discard(needRoot(s), changes, (path) => shell.trashItem(path)),
  'git:commit': (s, message) => git.commit(needRoot(s), message),
  'git:show': async (s, rel, staged) => decode(await git.show(needRoot(s), rel, staged))?.text ?? '(arquivo binário)',
  'git:base': (s, rel) => git.base(needRoot(s), rel),
  'git:stageText': (s, rel, text, expected) => git.stageText(needRoot(s), rel, text, expected),
  'git:branches': (s) => git.branches(needRoot(s)),
  'git:checkout': (s, branch, create) => git.checkout(needRoot(s), branch, create),
  'git:push': (s) => git.push(needRoot(s)),
  'git:pull': async (s) => void (await git.pull(needRoot(s))),
  'settings:set': (_, patch) => {
    const next = setSettings(patch)
    broadcastSettings(next)
    return next
  },
  'settings:ensure': () => ensureSettingsFile(),
  'theme:preview': ({ win }, name) => applyTitleBar(win, name),
  'term:create': async (s, cols, rows, program) => {
    if (program !== 'claude') return s.terminals.create(s.root, getSettings()['terminal.shell'], cols, rows)
    const path = await findClaude()
    if (!path) throw new Error('O Claude Code não está instalado.')
    return s.terminals.create(s.root, '', cols, rows, { ...launchOf(path), title: 'Claude' })
  },
  'claude:find': () => findClaude(),
  'term:write': (s, id, data) => s.terminals.write(id, data),
  'term:resize': (s, id, cols, rows) => s.terminals.resize(id, cols, rows),
  'term:kill': (s, id) => s.terminals.kill(id),
  'lsp:start': async (s, server) => {
    const { root } = s
    if (server === 'csharp' && !(await enableCsharp(s))) return null
    if (server === 'luau') await busy(s, 'Preparando a API do Roblox…', roblox.prepareApi())
    // A pasta pode ter sido trocada enquanto a pergunta ou o download aconteciam.
    if (s.root !== root) return null
    return s.languages.start(server, root)
  },
  'lsp:send': (s, id, message) => s.languages.send(id, message),
  'lsp:stop': (s, id) => s.languages.stop(id),
  'csharp:askAgain': (s) => void declined.delete(s.root ?? ''),
  'roblox:project': (s) => (s.root ? roblox.projectFile(s.root) : null),
  'roblox:sourcemap': (s) => (s.root ? roblox.sourcemap(s.root) : null),
  'roblox:create': (_, dir) => roblox.createProject(dir),
  'roblox:installPlugin': () => roblox.installPlugin(),
  'roblox:format': (s, path, text, tabSize, spaces) => roblox.format(s.root, path, text, tabSize, spaces),
  'rojo:start': (s) => s.rojo.start(needRoot(s)),
  'rojo:stop': (s) => s.rojo.stop(),
  'unity:project': (s) => {
    if (!s.root || !s.unity) return null
    s.unityConsole.start(s.root)
    return unity.describe(s.root)
  },
  'unity:connect': (s) => unity.connect(needRoot(s)),
  'unity:panels': (s) => (s.root && s.unity ? unity.panels(s.root) : []),
  'unity:font': (_, path) => unity.readFont(path),
  'unity:openEditor': (s) => unity.openEditor(needRoot(s))
}

ipcMain.handle('pearl', (event, channel: keyof Requests, args: never[]) => {
  const s = sessions.get(event.sender.id)
  const trusted = event.senderFrame?.url.startsWith(DEV_URL ?? `${APP_ORIGIN}/`)
  if (!s || !trusted || !Object.hasOwn(handlers, channel)) throw new Error('Chamada não permitida.')
  return (handlers[channel] as (s: Session, ...args: never[]) => unknown)(s, ...args)
})

const MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self' data:"
].join('; ')

/** Em produção a interface vem de app://, uma origem própria e mais restrita que file://. */
function serveApp(): void {
  const base = join(__dirname, '../renderer')
  protocol.handle('app', async (request) => {
    const path = resolve(base, '.' + decodeURIComponent(new URL(request.url).pathname))
    if (!path.startsWith(base + sep)) return new Response(null, { status: 403 })
    try {
      return new Response(new Uint8Array(await readFile(path)), {
        headers: {
          'content-type': MIME[extname(path)] ?? 'application/octet-stream',
          'content-security-policy': CSP
        }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

/** Separa pasta e arquivos passados na linha de comando: `pearl-code . src/app.ts:12:5` */
function parseArgs(argv: string[], cwd: string): { folder: string | null; files: FileTarget[] } {
  const isFile = (path: string): boolean => !!statSync(path, { throwIfNoEntry: false })?.isFile()
  const paths = argv
    .slice(1)
    .filter((arg) => !arg.startsWith('-'))
    .map((arg) => resolve(cwd, arg))
    // Em desenvolvimento o Electron recebe a pasta do próprio Pearl Code como argumento.
    .filter((path) => app.isPackaged || path !== app.getAppPath())
  return {
    folder: paths.find(isDir) ?? null,
    files: paths.flatMap((path): FileTarget[] => {
      const [, file, line, col] = /^(.+?):(\d+)(?::(\d+))?$/.exec(path) ?? []
      if (file && isFile(file)) return [{ path: file, at: { line: Number(line), col: Number(col ?? 1) } }]
      return isFile(path) ? [{ path }] : []
    })
  }
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }
])

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_event, argv, cwd) => {
    const { folder, files: paths } = parseArgs(argv, cwd)
    const open = [...sessions.values()]
    // Pedir uma pasta que já está aberta leva para a janela dela. É o que o Unity faz a cada duplo clique.
    const current = folder ? open.find((s) => s.root !== null && relative(s.root, folder) === '') : open.at(-1)
    if (!current) return createWindow(folder, paths)
    if (current.win.isMinimized()) current.win.restore()
    else if (!current.win.isVisible()) current.win.show()
    current.win.focus()
    emit(current.win.webContents, 'app:openFiles', paths)
  })

  // Só no perfil padrão: quem escolhe outra pasta (como os testes) quer começar do zero.
  if (!app.commandLine.hasSwitch('user-data-dir')) adoptOldProfile()
  void app.whenReady().then(() => {
    serveApp()
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) =>
      done(permission.startsWith('clipboard'))
    )
    // No macOS os atalhos de copiar e colar dependem do menu nativo.
    Menu.setApplicationMenu(
      process.platform === 'darwin'
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
        : null
    )
    const args = parseArgs(process.argv, process.cwd())
    const last = getSettings()['workbench.restoreSession'] && !args.files.length ? getState().lastFolder : null
    createWindow(args.folder ?? last, args.files)
    app.on('activate', () => {
      if (!sessions.size) createWindow(null)
    })
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
