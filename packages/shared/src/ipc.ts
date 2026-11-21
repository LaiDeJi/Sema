import type { ConnectionDraft, ConnectionView, ProbeRequest, ProbeResult } from './connection'
import type { Document, DocumentCreateDraft, DocumentSummary, TipTapDocument } from './documents'
import type { ProfileDraft, ProfileList, ProfileSettings } from './profile'

/**
 * Typed IPC contract. The renderer never touches files, keys, or the network:
 * everything goes through these channels, implemented in the main process.
 */
export const IPC = {
  appInfo: 'app:info',
  connectionGet: 'connection:get',
  connectionProbe: 'connection:probe',
  connectionSave: 'connection:save',
  connectionVerify: 'connection:verify',
  /** main → renderer; carries the renderer-safe view, never a key. */
  connectionChanged: 'connection:changed',
  profileList: 'profile:list',
  profileCreate: 'profile:create',
  profileSetActive: 'profile:set-active',
  documentsList: 'documents:list',
  documentsCreate: 'documents:create',
  documentsGet: 'documents:get',
  documentsSaveWorking: 'documents:save-working'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

export interface AppInfo {
  version: string
  platform: string
  electron: string
}

/** `connection:verify` result: the fresh view plus what the probe proved. */
export interface ConnectionVerifyResult {
  connection: ConnectionView
  probe: ProbeResult
}

export interface ConnectionApi {
  /** The one app-level connection, or null on first run. Never includes a key. */
  get(): Promise<ConnectionView | null>
  /** `获取模型列表`: a read-only `/models` probe; writes nothing. */
  probe(request: ProbeRequest): Promise<ProbeResult>
  /** Commits the record; the key crosses the bridge only here and on probe. */
  save(draft: ConnectionDraft): Promise<ConnectionView>
  /** `测试连接` / `重试`: re-probes the saved record and stamps the result. */
  verify(): Promise<ConnectionVerifyResult>
  /** Subscribes to main's `connection:changed`; returns the unsubscribe. */
  onChanged(listener: (connection: ConnectionView) => void): () => void
}

export interface ProfileApi {
  /** Scans the profile directory and reads the persisted active pointer. */
  list(): Promise<ProfileList>
  /** Writes one profile atomically and makes it active. */
  create(draft: ProfileDraft): Promise<ProfileSettings>
  /** Persists the active profile across restarts; returns that profile. */
  setActive(id: string): Promise<ProfileSettings>
}

/**
 * Document storage for one profile. Main owns the paths, ids, unit and
 * timestamps; the renderer only sends the draft and the live working JSON.
 * `openOrCreateFromTopic` is #26 and is deliberately absent here.
 */
export interface DocumentsApi {
  /** Scans `profiles/<id>/documents/`, newest first. */
  list(profileId: string): Promise<DocumentSummary[]>
  /** One blank draft at the chosen target; empty title becomes 无标题. */
  create(profileId: string, draft: DocumentCreateDraft): Promise<Document>
  get(profileId: string, documentId: string): Promise<Document>
  /** Autosave: replaces only `working` and bumps `updatedAt`. */
  saveWorking(profileId: string, documentId: string, working: TipTapDocument): Promise<Document>
}

/** Shape exposed on window.sema by the preload bridge. */
export interface SemaApi {
  appInfo(): Promise<AppInfo>
  connection: ConnectionApi
  profiles: ProfileApi
  documents: DocumentsApi
}
