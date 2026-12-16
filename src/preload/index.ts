import { contextBridge, ipcRenderer } from 'electron'
import type { PearlApi } from '../shared/types'

const api: PearlApi = {
  invoke: (channel, ...args) => ipcRenderer.invoke('pearl', channel, args),
  on: (channel, listener) => {
    const handler = (_: unknown, name: string, payload: any): void => {
      if (name === channel) listener(payload)
    }
    ipcRenderer.on('pearl', handler)
    return () => ipcRenderer.off('pearl', handler)
  }
}

contextBridge.exposeInMainWorld('pearl', api)
