/**
 * Typed IPC contract. The renderer never touches files, keys, or the network:
 * everything goes through these channels, implemented in the main process.
 */
export const IPC = {
  appInfo: 'app:info'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

export interface AppInfo {
  version: string
  platform: string
  electron: string
}

/** Shape exposed on window.sema by the preload bridge. */
export interface SemaApi {
  appInfo(): Promise<AppInfo>
}
