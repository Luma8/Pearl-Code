import { contextBridge, ipcRenderer } from 'electron'
import type { LumaApi } from '../shared/types'

const api: LumaApi = {
  invoke: (channel, ...args) => ipcRenderer.invoke('luma', channel, args),
  on: (channel, listener) => {
    const handler = (_: unknown, name: string, payload: any): void => {
      if (name === channel) listener(payload)
    }
    ipcRenderer.on('luma', handler)
    return () => ipcRenderer.off('luma', handler)
  }
}

contextBridge.exposeInMainWorld('luma', api)
