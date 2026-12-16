import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultSettings, type Settings } from '../shared/types'

interface AppState {
  lastFolder: string | null
  recent: string[]
  bounds: { width: number; height: number; x?: number; y?: number; maximized?: boolean }
}

const dir = (): string => app.getPath('userData')
export const settingsPath = (): string => join(dir(), 'settings.json')
const statePath = (): string => join(dir(), 'state.json')

const write = (path: string, value: unknown): void => {
  mkdirSync(dir(), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n')
}

let state: AppState | null = null
export function getState(): AppState {
  if (!state) {
    state = { lastFolder: null, recent: [], bounds: { width: 1280, height: 820 } }
    try {
      Object.assign(state, JSON.parse(readFileSync(statePath(), 'utf8')))
    } catch {
      // Primeira execução ou arquivo corrompido: começa do zero.
    }
  }
  return state
}

export function updateState(patch: Partial<AppState>): void {
  write(statePath(), Object.assign(getState(), patch))
}

export function rememberFolder(path: string): void {
  updateState({ lastFolder: path, recent: [path, ...getState().recent.filter((p) => p !== path)].slice(0, 12) })
}

let settings: Settings | null = null

/** Lê o settings.json e ignora valores do tipo errado. Lança erro se o JSON for inválido. */
export function loadSettings(): Settings {
  const raw = existsSync(settingsPath()) ? JSON.parse(readFileSync(settingsPath(), 'utf8')) : {}
  const valid = Object.entries(raw ?? {}).filter(
    ([key, value]) => key in defaultSettings && typeof value === typeof defaultSettings[key as keyof Settings]
  )
  settings = { ...defaultSettings, ...Object.fromEntries(valid) }
  return settings
}

export function getSettings(): Settings {
  if (settings) return settings
  try {
    return loadSettings()
  } catch {
    return (settings = { ...defaultSettings })
  }
}

export function setSettings(patch: Partial<Settings>): Settings {
  // Recarrega antes de gravar: um JSON quebrado pelo usuário não pode ser sobrescrito.
  try {
    loadSettings()
  } catch {
    throw new Error('O settings.json tem um erro de sintaxe. Corrija o arquivo antes de mudar por aqui.')
  }
  settings = { ...getSettings(), ...patch }
  write(settingsPath(), settings)
  return settings
}

export function ensureSettingsFile(): string {
  if (!existsSync(settingsPath())) write(settingsPath(), getSettings())
  return settingsPath()
}
