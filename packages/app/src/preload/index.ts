import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type ConnectionView, type SemaApi } from '@sema/shared'

const api: SemaApi = {
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
  connection: {
    get: () => ipcRenderer.invoke(IPC.connectionGet),
    probe: (request) => ipcRenderer.invoke(IPC.connectionProbe, request),
    save: (draft) => ipcRenderer.invoke(IPC.connectionSave, draft),
    verify: () => ipcRenderer.invoke(IPC.connectionVerify),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, view: ConnectionView): void => listener(view)
      ipcRenderer.on(IPC.connectionChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.connectionChanged, handler)
      }
    }
  },
  profiles: {
    list: () => ipcRenderer.invoke(IPC.profileList),
    create: (draft) => ipcRenderer.invoke(IPC.profileCreate, draft),
    setActive: (id) => ipcRenderer.invoke(IPC.profileSetActive, id)
  },
  documents: {
    list: (profileId) => ipcRenderer.invoke(IPC.documentsList, profileId),
    create: (profileId, draft) => ipcRenderer.invoke(IPC.documentsCreate, { profileId, draft }),
    get: (profileId, documentId) => ipcRenderer.invoke(IPC.documentsGet, { profileId, documentId }),
    saveWorking: (profileId, documentId, working) =>
      ipcRenderer.invoke(IPC.documentsSaveWorking, { profileId, documentId, working })
  }
}

contextBridge.exposeInMainWorld('sema', api)
