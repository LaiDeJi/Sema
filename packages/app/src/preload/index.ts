import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type SemaApi } from '@sema/shared'

const api: SemaApi = {
  appInfo: () => ipcRenderer.invoke(IPC.appInfo)
}

contextBridge.exposeInMainWorld('sema', api)
