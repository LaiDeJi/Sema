import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type SemaApi } from '@sema/shared'

const api: SemaApi = {
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
  connection: {
    get: () => ipcRenderer.invoke(IPC.connectionGet),
    probe: (request) => ipcRenderer.invoke(IPC.connectionProbe, request),
    save: (draft) => ipcRenderer.invoke(IPC.connectionSave, draft)
  }
}

contextBridge.exposeInMainWorld('sema', api)
