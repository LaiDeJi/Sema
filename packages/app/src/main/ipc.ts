import { app, ipcMain } from 'electron'
import { IPC, type AppInfo } from '@sema/shared'

/**
 * All privileged work is registered here. The renderer only ever sees
 * typed request/response shapes from packages/shared.
 */
export function registerIpc(): void {
  ipcMain.handle(
    IPC.appInfo,
    (): AppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron
    })
  )
}
