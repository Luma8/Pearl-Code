import { themeNames, themeOf, type ThemeName } from '../../shared/themes'
import * as ed from './editor'
import { enableCsharp, restartLanguageServers } from './lsp'
import { languageName, monaco } from './monaco'
import { goToChange } from './review/marks'
import * as roblox from './roblox'
import { attempt, call, get, set, shownTheme, type MenuItem, type SidebarView } from './store'
import * as terms from './terminals'
import * as unity from './unity'
import * as ws from './workspace'

export interface Command {
  id: string
  title: string
  key?: string
  run: () => unknown
}

const showView = (view: SidebarView): void => {
  set({ sidebar: view, reading: false })
  // O campo só existe depois que a barra lateral aparece.
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-autofocus="${view}"]`)?.focus())
}

const zoom = (step: number | null): Promise<void> => {
  const size = step === null ? 14 : Math.min(40, Math.max(8, get().settings['editor.fontSize'] + step))
  return ws.changeSettings({ 'editor.fontSize': size })
}

const toggle = (key: 'editor.wordWrap' | 'editor.minimap' | 'files.autoSave' | 'editor.formatOnSave' | 'workbench.animations') => () =>
  ws.changeSettings({ [key]: !get().settings[key] })

const setTheme = (name: ThemeName): Promise<void> => {
  // Muda já na tela; gravar no disco leva alguns instantes.
  set((s) => ({ settings: { ...s.settings, 'workbench.theme': name } }))
  return ws.changeSettings({ 'workbench.theme': name })
}

/** Lista de temas: percorrer mostra cada um na hora, e Esc volta ao anterior. */
function chooseTheme(): void {
  const current = get().settings['workbench.theme']
  const show = (name: ThemeName): void => {
    if (shownTheme(get()) === name) return
    set({ themePreview: name })
    void call('theme:preview', name)
  }
  set({
    palette: {
      kind: 'pick',
      placeholder: 'Escolha um tema',
      selected: themeNames.indexOf(current),
      items: themeNames.map((name) => {
        const t = themeOf(name)
        return {
          label: t.label,
          detail: t.work ?? '',
          swatch: { bg: t.bg, colors: [t.glow, t.fn, t.string, t.number, t.type] },
          preview: () => show(name),
          run: () => attempt(() => setTheme(name))
        }
      }),
      onClose: () => {
        set({ themePreview: null })
        void call('theme:preview', get().settings['workbench.theme'])
      }
    }
  })
}

/** Último tema usado do outro lado, para ir e voltar entre os dois preferidos. */
const lastUsed: Record<'light' | 'dark', ThemeName> = { light: 'pearl-light', dark: 'pearl-dark' }

function toggleLight(): Promise<void> {
  const current = get().settings['workbench.theme']
  const { light } = themeOf(current)
  lastUsed[light ? 'light' : 'dark'] = current
  return setTheme(lastUsed[light ? 'dark' : 'light'])
}

const list: Command[] = [
  { id: 'file.new', title: 'Novo arquivo', key: 'Ctrl+N', run: ed.newFile },
  { id: 'window.new', title: 'Nova janela', key: 'Ctrl+Shift+N', run: () => call('app:newWindow') },
  {
    id: 'file.open',
    title: 'Abrir arquivo…',
    key: 'Ctrl+O',
    run: async () => {
      const path = await call('dialog:file')
      if (path) await ed.openFile(path)
    }
  },
  { id: 'folder.open', title: 'Abrir pasta…', key: 'Ctrl+K Ctrl+O', run: () => ws.openFolder() },
  {
    id: 'folder.recent',
    title: 'Abrir pasta recente…',
    run: async () => {
      const recent = await call('app:recent')
      set({
        palette: {
          kind: 'pick',
          placeholder: 'Escolha uma pasta recente',
          items: recent.map((path) => ({ label: path, run: () => attempt(() => ws.openFolder(path)) }))
        }
      })
    }
  },
  { id: 'folder.close', title: 'Fechar pasta', run: ws.closeFolder },
  { id: 'file.save', title: 'Salvar', key: 'Ctrl+S', run: () => ed.save() },
  { id: 'file.saveAs', title: 'Salvar como…', key: 'Ctrl+Shift+S', run: () => ed.saveAs() },
  { id: 'file.saveAll', title: 'Salvar tudo', run: ed.saveAll },
  {
    id: 'tab.close',
    title: 'Fechar aba',
    key: 'Ctrl+W',
    run: () => {
      const id = ed.activeId()
      if (id) return ed.closeTabs([id], get().activeGroup)
    }
  },
  { id: 'tab.closeAll', title: 'Fechar todas as abas', run: () => ed.closeTabs(get().tabs.map((t) => t.id)) },
  { id: 'tab.next', title: 'Próxima aba', key: 'Ctrl+Tab', run: () => ed.cycleTab(1) },
  { id: 'tab.previous', title: 'Aba anterior', key: 'Ctrl+Shift+Tab', run: () => ed.cycleTab(-1) },
  { id: 'tab.moveRight', title: 'Mover aba para a direita', key: 'Ctrl+Alt+→', run: () => ed.moveActiveTab('right') },
  { id: 'tab.moveLeft', title: 'Mover aba para a esquerda', key: 'Ctrl+Alt+←', run: () => ed.moveActiveTab('left') },
  { id: 'window.close', title: 'Fechar janela', key: 'Alt+F4', run: () => call('app:closeWindow') },

  { id: 'edit.undo', title: 'Desfazer', key: 'Ctrl+Z', run: () => ed.trigger('undo') },
  { id: 'edit.redo', title: 'Refazer', key: 'Ctrl+Y', run: () => ed.trigger('redo') },
  { id: 'edit.cut', title: 'Recortar', key: 'Ctrl+X', run: () => ed.trigger('editor.action.clipboardCutAction') },
  { id: 'edit.copy', title: 'Copiar', key: 'Ctrl+C', run: () => ed.trigger('editor.action.clipboardCopyAction') },
  { id: 'edit.paste', title: 'Colar', key: 'Ctrl+V', run: () => ed.trigger('editor.action.clipboardPasteAction') },
  { id: 'edit.find', title: 'Localizar no arquivo', key: 'Ctrl+F', run: () => ed.trigger('actions.find') },
  { id: 'edit.replace', title: 'Substituir no arquivo', key: 'Ctrl+H', run: () => ed.trigger('editor.action.startFindReplaceAction') },
  { id: 'edit.comment', title: 'Comentar ou descomentar linha', key: 'Ctrl+/', run: () => ed.trigger('editor.action.commentLine') },
  { id: 'edit.format', title: 'Formatar documento', key: 'Shift+Alt+F', run: () => ed.trigger('editor.action.formatDocument') },

  { id: 'go.file', title: 'Ir para arquivo…', key: 'Ctrl+P', run: () => set({ palette: { kind: 'quick', text: '' } }) },
  { id: 'go.command', title: 'Paleta de comandos…', key: 'Ctrl+Shift+P', run: () => set({ palette: { kind: 'quick', text: '>' } }) },
  { id: 'go.line', title: 'Ir para linha…', key: 'Ctrl+G', run: () => set({ palette: { kind: 'quick', text: ':' } }) },
  { id: 'go.symbol', title: 'Ir para símbolo no arquivo…', key: 'Ctrl+Shift+O', run: () => ed.trigger('editor.action.quickOutline') },
  { id: 'go.projectSymbol', title: 'Ir para símbolo no projeto…', key: 'Ctrl+T', run: () => set({ palette: { kind: 'quick', text: '#' } }) },
  { id: 'go.back', title: 'Voltar', key: 'Alt+←', run: () => ed.navigate('back') },
  { id: 'go.forward', title: 'Avançar', key: 'Alt+→', run: () => ed.navigate('forward') },
  { id: 'go.definition', title: 'Ir para definição', key: 'F12', run: () => ed.trigger('editor.action.revealDefinition') },
  { id: 'go.definitionAside', title: 'Abrir definição ao lado', key: 'Ctrl+K F12', run: ed.definitionAside },
  { id: 'go.references', title: 'Mostrar referências', key: 'Shift+F12', run: () => ed.trigger('editor.action.goToReferences') },

  { id: 'go.implementation', title: 'Ir para implementação', key: 'Ctrl+F12', run: () => ed.trigger('editor.action.goToImplementation') },
  { id: 'edit.rename', title: 'Renomear em todo o projeto', key: 'F2', run: () => ed.trigger('editor.action.rename') },
  { id: 'edit.quickFix', title: 'Correção rápida…', key: 'Ctrl+.', run: () => ed.trigger('editor.action.quickFix') },
  { id: 'languages.restart', title: 'Reiniciar inteligência de código', run: restartLanguageServers },
  { id: 'csharp.enable', title: 'C#: ativar nesta pasta', run: enableCsharp },

  { id: 'view.explorer', title: 'Mostrar explorador', key: 'Ctrl+Shift+E', run: () => showView('explorer') },
  {
    id: 'view.search',
    title: 'Buscar nos arquivos',
    key: 'Ctrl+Shift+F',
    run: () => {
      const editor = ed.getEditor()
      const selection = editor.getSelection()
      const text = selection && editor.getModel()?.getValueInRange(selection)
      if (text && !text.includes('\n')) ws.updateSearch({ query: text })
      showView('search')
    }
  },
  { id: 'view.git', title: 'Mostrar controle de versão', key: 'Ctrl+Shift+G', run: () => showView('git') },
  { id: 'view.unity', title: 'Mostrar Unity', key: 'Ctrl+Shift+U', run: () => showView('unity') },
  {
    id: 'view.claude',
    title: 'Mostrar Claude',
    key: 'Ctrl+Shift+L',
    run: () => {
      // A interface do Claude Code precisa de espaço para não quebrar as linhas.
      set((s) => ({ sidebarWidth: Math.max(s.sidebarWidth, 440) }))
      showView('claude')
    }
  },
  { id: 'view.split', title: 'Dividir editor', key: 'Ctrl+\\', run: () => ed.split() },
  { id: 'view.group1', title: 'Focar a primeira divisão', key: 'Ctrl+1', run: () => ed.focusGroupAt(0) },
  { id: 'view.group2', title: 'Focar a segunda divisão', key: 'Ctrl+2', run: () => ed.focusGroupAt(1) },
  { id: 'view.group3', title: 'Focar a terceira divisão', key: 'Ctrl+3', run: () => ed.focusGroupAt(2) },
  { id: 'view.sidebar', title: 'Alternar barra lateral', key: 'Ctrl+B', run: () => set((s) => ({ sidebar: s.sidebar ? null : 'explorer', reading: false })) },
  {
    id: 'view.sidebarSide',
    title: 'Mudar barra lateral de lado',
    key: 'Ctrl+Shift+H',
    run: () => ws.changeSettings({ 'workbench.sidebarSide': get().settings['workbench.sidebarSide'] === 'right' ? 'left' : 'right' })
  },
  { id: 'view.reading', title: 'Alternar modo leitura', key: 'F9', run: () => set((s) => ({ reading: !s.reading })) },
  { id: 'view.problems', title: 'Alternar problemas', key: 'Ctrl+Shift+M', run: () => set((s) => ({ panel: s.panel === 'problems' ? null : 'problems', reading: false })) },
  { id: 'view.revealActive', title: 'Revelar arquivo ativo no explorador', run: () => { const path = ed.activeTab()?.path; if (path) return ws.revealInTree(path) } },
  { id: 'view.zoomIn', title: 'Aumentar fonte', key: 'Ctrl+=', run: () => zoom(1) },
  { id: 'view.zoomOut', title: 'Diminuir fonte', key: 'Ctrl+-', run: () => zoom(-1) },
  { id: 'view.zoomReset', title: 'Restaurar tamanho da fonte', key: 'Ctrl+0', run: () => zoom(null) },
  { id: 'view.wordWrap', title: 'Alternar quebra de linha', key: 'Alt+Z', run: toggle('editor.wordWrap') },
  { id: 'view.minimap', title: 'Alternar minimapa', run: toggle('editor.minimap') },
  { id: 'view.themes', title: 'Escolher tema…', key: 'Ctrl+K Ctrl+T', run: chooseTheme },
  { id: 'view.theme', title: 'Alternar tema claro e escuro', run: toggleLight },
  { id: 'view.animations', title: 'Alternar animações', run: toggle('workbench.animations') },
  { id: 'view.refresh', title: 'Recarregar pasta', run: ws.refreshAll },

  { id: 'terminal.toggle', title: 'Alternar terminal', key: 'Ctrl+J', run: () => (get().panel === 'terminal' && !get().reading ? (set({ panel: null }), ed.focusEditor()) : terms.showTerminal()) },
  { id: 'terminal.new', title: 'Novo terminal', key: 'Ctrl+Shift+`', run: () => { set({ reading: false }); return terms.createTerminal() } },
  {
    id: 'terminal.kill',
    title: 'Encerrar terminal atual',
    run: () => {
      const { activeTerminal } = get()
      if (activeTerminal !== null) terms.killTerminal(activeTerminal)
    }
  },

  { id: 'explorer.newFile', title: 'Novo arquivo na pasta', run: () => ws.startCreate(false) },
  { id: 'explorer.newFolder', title: 'Nova pasta', run: () => ws.startCreate(true) },
  { id: 'git.review', title: 'Git: revisar mudanças', key: 'Ctrl+Shift+D', run: ed.openReview },
  { id: 'git.nextChange', title: 'Git: próxima mudança no arquivo', key: 'Alt+F5', run: () => goToChange(ed.getEditor(), 1) },
  { id: 'git.previousChange', title: 'Git: mudança anterior no arquivo', key: 'Shift+Alt+F5', run: () => goToChange(ed.getEditor(), -1) },
  { id: 'git.commit', title: 'Git: commitar', run: ws.gitCommit },
  { id: 'git.branch', title: 'Git: trocar ou criar branch…', run: () => ws.pickBranch(attempt) },
  { id: 'git.push', title: 'Git: enviar (push)', run: ws.gitPush },
  { id: 'git.pull', title: 'Git: receber (pull)', run: ws.gitPull },
  { id: 'git.init', title: 'Git: criar repositório nesta pasta', run: ws.gitInit },

  { id: 'roblox.new', title: 'Roblox: novo projeto…', run: roblox.newProject },
  { id: 'roblox.sync', title: 'Roblox: ligar ou desligar sincronização com o Studio', run: roblox.toggleSync },
  { id: 'roblox.plugin', title: 'Roblox: instalar plugin no Studio…', run: roblox.installPlugin },

  { id: 'unity.connect', title: 'Unity: conectar este projeto…', run: unity.connectProject },
  { id: 'unity.script', title: 'Unity: novo script…', run: unity.newScript },
  { id: 'unity.screen', title: 'Unity: ver a tela do UI Toolkit', key: 'Ctrl+K V', run: unity.showScreen },
  { id: 'unity.console', title: 'Unity: alternar console', run: () => set((s) => ({ panel: s.panel === 'unity' ? null : 'unity', reading: false })) },

  { id: 'settings.open', title: 'Abrir configurações', key: 'Ctrl+,', run: async () => ed.openFile(await call('settings:ensure')) },
  { id: 'settings.autoSave', title: 'Alternar salvamento automático', run: toggle('files.autoSave') },
  { id: 'settings.formatOnSave', title: 'Alternar formatar ao salvar', run: toggle('editor.formatOnSave') },
  {
    id: 'editor.language',
    title: 'Mudar linguagem do arquivo…',
    run: () => {
      const ids = [...new Set(monaco.languages.getLanguages().map((l) => l.id))]
      set({
        palette: {
          kind: 'pick',
          placeholder: 'Escolha a linguagem deste arquivo',
          items: ids
            .map((id) => ({ label: languageName(id), detail: id, run: () => ed.setLanguage(id) }))
            .sort((a, b) => a.label.localeCompare(b.label))
        }
      })
    }
  },
  {
    id: 'editor.indent',
    title: 'Mudar recuo do arquivo…',
    run: () =>
      set({
        palette: {
          kind: 'pick',
          placeholder: 'Escolha o recuo deste arquivo',
          items: [2, 4, 8].flatMap((size) => [
            { label: `${size} espaços`, run: () => ed.setIndent(true, size) },
            { label: `Tabulação de largura ${size}`, run: () => ed.setIndent(false, size) }
          ])
        }
      })
  },
  { id: 'app.devtools', title: 'Ferramentas de desenvolvedor', key: 'Ctrl+Shift+I', run: () => call('app:devtools') }
]

export const commands = new Map(list.map((c) => [c.id, c]))
export const run = (id: string): void => attempt(commands.get(id)!.run)
export const menuItem = (id: string, label?: string): MenuItem => {
  const command = commands.get(id)!
  return { label: label ?? command.title, key: command.key, run: () => run(id) }
}
/** Texto para dicas: "Salvar (Ctrl+S)". */
export const hint = (id: string): string => {
  const { title, key } = commands.get(id)!
  return key ? `${title} (${key})` : title
}

/** Comandos do Pearl Code seguidos das ações do próprio editor. */
export function paletteCommands(): Command[] {
  const own = new Set(list.map((c) => c.title.toLowerCase()))
  const actions = ed
    .getEditor()
    .getSupportedActions()
    .filter((a) => a.label && !own.has(a.label.toLowerCase()) && a.id !== 'editor.action.quickCommand')
    .map((a) => ({ id: a.id, title: a.label, run: () => { ed.focusEditor(); return a.run() } }))
  return [...list, ...actions]
}

// ---------------------------------------------------------------- atalhos

// Estes já são tratados pelo editor, que precisa do foco para agir.
const NATIVE = /^(edit\.|go\.(symbol|definition|references|implementation)|window\.close)/
const bindings = new Map(list.filter((c) => c.key && !NATIVE.test(c.id)).map((c) => [c.key!, c.id]))
bindings.set('F1', 'go.command')
bindings.set('Ctrl+`', 'terminal.toggle')
bindings.set('Ctrl+Shift+=', 'view.zoomIn')
bindings.set('Ctrl+F4', 'tab.close')

// Dentro do terminal estas teclas pertencem ao shell.
const SHELL_KEYS = new Set(['Ctrl+N', 'Ctrl+O', 'Ctrl+S', 'Ctrl+W', 'Ctrl+B', 'Ctrl+G', 'Ctrl+K', 'Ctrl+0', 'Ctrl+T', 'Ctrl+\\', 'Alt+Z', 'Alt+←', 'Alt+→'])

function chordOf(event: KeyboardEvent): string {
  let key = event.key
  if (event.code === 'Backquote') key = '`'
  else if (event.code === 'Equal') key = '='
  else if (event.code === 'Minus') key = '-'
  else if (key === 'ArrowLeft') key = '←'
  else if (key === 'ArrowRight') key = '→'
  else if (key.length === 1) key = key.toUpperCase()
  return [(event.ctrlKey || event.metaKey) && 'Ctrl', event.shiftKey && 'Shift', event.altKey && 'Alt', key]
    .filter(Boolean)
    .join('+')
}

let pendingChord = 0
export function installKeybindings(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      const chord = chordOf(event)
      const inTerminal = (event.target as HTMLElement).closest?.('.terminal-view')
      if (inTerminal && SHELL_KEYS.has(chord)) return
      // O Claude Code usa vários Ctrl+letra; com ele em uso, só os atalhos com Shift e as teclas F ficam com o editor.
      if (inTerminal?.closest('.side-view') && !/^(Ctrl\+Shift\+|Ctrl\+(P|J|Tab)$|F\d)/.test(chord)) return

      if (chord === 'Ctrl+K') {
        pendingChord = Date.now()
        return
      }
      if (/^(Control|Shift|Alt|Meta)$/.test(event.key)) return
      // A tecla seguinte ao Ctrl+K encerra a espera, seja qual for.
      const second = Date.now() - pendingChord < 3000 && bindings.get(`Ctrl+K ${chord}`)
      pendingChord = 0
      if (second) {
        // Sem stopPropagation: o editor também espera a segunda tecla para sair do acorde.
        event.preventDefault()
        return run(second)
      }
      const id = bindings.get(chord)
      if (!id) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat || id.startsWith('tab.') || id.startsWith('view.zoom')) run(id)
    },
    true
  )
}
