import { ipcMain } from 'electron'
import {
  IPC,
  JournalExclusionOutcomeSchema,
  isJournalRange,
  type JournalChanged,
  type JournalListRequest
} from '@sema/shared'
import type { JournalReader } from './journal-reader'
import type { JournalDecisions } from './journal-decisions'

/**
 * The journal's typed IPC surface. Every handler validates its raw payload
 * before the reader touches a file; the renderer never receives a path.
 */
function objectBody(raw: unknown, code: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error(code)
  return raw as Record<string, unknown>
}

function requiredString(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

function optionalString(value: unknown, code: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(code)
  return value
}

function listRequest(raw: unknown): JournalListRequest {
  const body = objectBody(raw, 'journal-request-invalid')
  const range = body['range']
  if (!isJournalRange(range)) throw new Error('journal-range-invalid')
  return {
    profileId: requiredString(body['profileId'], 'profile-id-invalid'),
    range,
    category: optionalString(body['category'], 'journal-category-invalid'),
    query: optionalString(body['query'], 'journal-query-invalid')
  }
}

function profileRequest(raw: unknown): { profileId: string } {
  const body = objectBody(raw, 'journal-request-invalid')
  return { profileId: requiredString(body['profileId'], 'profile-id-invalid') }
}

export interface JournalIpcDeps {
  reader: JournalReader
  decisions: JournalDecisions
  /** Main → renderer; one profile's new all-time counts. */
  onChanged: (change: JournalChanged) => void
}

function decisionRequest(raw: unknown): { profileId: string; eventId: string } {
  const body = objectBody(raw, 'journal-request-invalid')
  return {
    profileId: requiredString(body['profileId'], 'profile-id-invalid'),
    eventId: requiredString(body['eventId'], 'journal-event-id-invalid')
  }
}

export function registerJournalIpc(deps: JournalIpcDeps): void {
  const { reader, decisions } = deps
  ipcMain.handle(IPC.journalList, (_event, raw: unknown) => reader.list(listRequest(raw)))

  ipcMain.handle(IPC.journalStats, (_event, raw: unknown) => {
    const body = objectBody(raw, 'journal-request-invalid')
    const range = body['range']
    if (!isJournalRange(range)) throw new Error('journal-range-invalid')
    return reader.stats({
      profileId: requiredString(body['profileId'], 'profile-id-invalid'),
      range
    })
  })

  ipcMain.handle(IPC.journalCount, (_event, raw: unknown) => reader.count(profileRequest(raw)))

  // The band's level read is read-only; apply/undo/dismiss go through
  // `profile:update`, so this channel never writes a profile or an event.
  ipcMain.handle(IPC.journalLevelImpressions, (_event, raw: unknown) =>
    reader.levelImpressions(profileRequest(raw))
  )

  ipcMain.handle(IPC.journalResolveSource, (_event, raw: unknown) => {
    const body = objectBody(raw, 'journal-request-invalid')
    return reader.resolveSource({
      profileId: requiredString(body['profileId'], 'profile-id-invalid'),
      documentId: requiredString(body['documentId'], 'document-id-invalid'),
      documentVersionId: requiredString(body['documentVersionId'], 'document-version-id-invalid'),
      issueId: requiredString(body['issueId'], 'issue-id-invalid')
    })
  })

  ipcMain.handle(IPC.journalTopCategories, (_event, raw: unknown) => {
    const body = objectBody(raw, 'journal-request-invalid')
    const limit = body['limit']
    if (
      limit !== undefined &&
      (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0 || limit > 20)
    ) {
      throw new Error('journal-limit-invalid')
    }
    return reader.topCategories({
      profileId: requiredString(body['profileId'], 'profile-id-invalid'),
      ...(typeof limit === 'number' ? { limit } : {})
    })
  })

  ipcMain.handle(IPC.journalExclude, async (_event, raw: unknown) => {
    const request = decisionRequest(raw)
    const body = objectBody(raw, 'journal-request-invalid')
    const outcome = JournalExclusionOutcomeSchema.safeParse(body['outcome'])
    if (!outcome.success) throw new Error('journal-exclusion-outcome-invalid')
    const reasonL1 = optionalString(body['reasonL1'], 'journal-exclusion-reason-invalid')

    const result = await decisions.exclude({
      ...request,
      outcome: outcome.data,
      ...(reasonL1 !== null ? { reasonL1 } : {})
    })
    deps.onChanged({ profileId: request.profileId, totals: result.totals })
    return result
  })

  ipcMain.handle(IPC.journalUnexclude, async (_event, raw: unknown) => {
    const request = decisionRequest(raw)
    const result = await decisions.unexclude(request)
    deps.onChanged({ profileId: request.profileId, totals: result.totals })
    return result
  })
}
