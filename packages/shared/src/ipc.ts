import type { ConnectionDraft, ConnectionView, ProbeRequest, ProbeResult } from './connection'

/**
 * Typed IPC contract. The renderer never touches files, keys, or the network:
 * everything goes through these channels, implemented in the main process.
 */
export const IPC = {
  appInfo: 'app:info',
  connectionGet: 'connection:get',
  connectionProbe: 'connection:probe',
  connectionSave: 'connection:save'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

export interface AppInfo {
  version: string
  platform: string
  electron: string
}

export interface ConnectionApi {
  /** The one app-level connection, or null on first run. Never includes a key. */
  get(): Promise<ConnectionView | null>
  /** `获取模型列表`: a read-only `/models` probe; writes nothing. */
  probe(request: ProbeRequest): Promise<ProbeResult>
  /** Commits the record; the key crosses the bridge only here and on probe. */
  save(draft: ConnectionDraft): Promise<ConnectionView>
}

/** Shape exposed on window.sema by the preload bridge. */
export interface SemaApi {
  appInfo(): Promise<AppInfo>
  connection: ConnectionApi
}
