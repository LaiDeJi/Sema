import { ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { IPC, type LogsInfo } from '@sema/shared'
import type { LogWriter } from './log-writer'

export interface RegisterLogsIpcOptions {
  logWriter: LogWriter
  /** `userData/logs`; the same directory the writer appends to. */
  dir: string
}

/**
 * The global call-log row (docs/design/settings.md): sizes, a global clear
 * through the writer, and opening the folder in the OS file manager. The
 * renderer never touches `fs` or `shell`.
 */
export function registerLogsIpc({ logWriter, dir }: RegisterLogsIpcOptions): void {
  ipcMain.handle(IPC.logsInfo, (): Promise<LogsInfo> => logWriter.info())

  ipcMain.handle(IPC.logsClear, async (): Promise<LogsInfo> => {
    await logWriter.clear()
    return logWriter.info()
  })

  ipcMain.handle(IPC.logsOpenFolder, async (): Promise<void> => {
    // The directory does not exist until the first line; open an empty folder
    // rather than failing the action.
    await mkdir(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) throw new Error('logs-open-folder-failed', { cause: new Error(error) })
  })
}
