import { ipcMain } from 'electron'
import { DrillLengthSchema, DrillScopeSchema, IPC } from '@sema/shared'
import type { DrillService } from './drill-service'
import type { DrillCancelOptions, DrillFinishOptions } from './drill-service'

/**
 * The drill surface's typed IPC. Every payload is validated before the service
 * reads a journal, calls a model, or writes a record; the renderer never
 * receives a path and never builds a prompt.
 */
function objectBody(raw: unknown, code: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) throw new Error(code)
  return raw as Record<string, unknown>
}

function requiredString(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

function requiredBoolean(value: unknown, code: string): boolean {
  if (typeof value !== 'boolean') throw new Error(code)
  return value
}

/** An answer may be empty: deleting everything is still an answer to judge. */
function requiredAnswer(value: unknown): string {
  if (typeof value !== 'string') throw new Error('drill-answer-invalid')
  return value
}

function profileRequest(raw: unknown): { profileId: string } {
  const body = objectBody(raw, 'drills-request-invalid')
  return { profileId: requiredString(body['profileId'], 'profile-id-invalid') }
}

function scopeLengthBody(raw: unknown): {
  profileId: string
  scope: ReturnType<typeof DrillScopeSchema.parse>
  length: ReturnType<typeof DrillLengthSchema.parse>
} {
  const body = objectBody(raw, 'drills-request-invalid')
  return {
    profileId: requiredString(body['profileId'], 'profile-id-invalid'),
    scope: DrillScopeSchema.parse(body['scope']),
    length: DrillLengthSchema.parse(body['length'])
  }
}

function cancelOptions(raw: unknown): DrillCancelOptions {
  const body = objectBody(raw, 'drills-request-invalid')
  return {
    profileId: requiredString(body['profileId'], 'profile-id-invalid'),
    runId: requiredString(body['runId'], 'run-id-invalid')
  }
}

function sessionOptions(raw: unknown): DrillFinishOptions {
  const body = objectBody(raw, 'drills-request-invalid')
  return {
    profileId: requiredString(body['profileId'], 'profile-id-invalid'),
    sessionId: requiredString(body['sessionId'], 'drill-session-id-invalid')
  }
}

export function registerDrillsIpc(service: DrillService): void {
  ipcMain.handle(IPC.drillsPreview, (_event, raw: unknown) => service.preview(scopeLengthBody(raw)))
  ipcMain.handle(IPC.drillsStart, (_event, raw: unknown) => service.start(scopeLengthBody(raw)))
  ipcMain.handle(IPC.drillsCancel, (_event, raw: unknown) => service.cancel(cancelOptions(raw)))

  ipcMain.handle(IPC.drillsJudge, (_event, raw: unknown) => {
    const body = objectBody(raw, 'drills-request-invalid')
    return service.judge({
      profileId: requiredString(body['profileId'], 'profile-id-invalid'),
      sessionId: requiredString(body['sessionId'], 'drill-session-id-invalid'),
      sourceEventId: requiredString(body['sourceEventId'], 'drill-exercise-id-invalid'),
      answer: requiredAnswer(body['answer']),
      hintUsed: requiredBoolean(body['hintUsed'], 'drill-hint-invalid'),
      runId: requiredString(body['runId'], 'run-id-invalid')
    })
  })
  ipcMain.handle(IPC.drillsJudgeCancel, (_event, raw: unknown) =>
    service.cancelJudge(cancelOptions(raw))
  )

  ipcMain.handle(IPC.drillsSkip, (_event, raw: unknown) => {
    const body = objectBody(raw, 'drills-request-invalid')
    return service.skip({
      profileId: requiredString(body['profileId'], 'profile-id-invalid'),
      sessionId: requiredString(body['sessionId'], 'drill-session-id-invalid'),
      sourceEventId: requiredString(body['sourceEventId'], 'drill-exercise-id-invalid'),
      answer: requiredAnswer(body['answer']),
      hintUsed: requiredBoolean(body['hintUsed'], 'drill-hint-invalid')
    })
  })

  ipcMain.handle(IPC.drillsFinish, (_event, raw: unknown) => service.finish(sessionOptions(raw)))
  ipcMain.handle(IPC.drillsAbandon, (_event, raw: unknown) => service.abandon(sessionOptions(raw)))
  ipcMain.handle(IPC.drillsGet, (_event, raw: unknown) => service.get(sessionOptions(raw)))
  ipcMain.handle(IPC.drillsHistory, (_event, raw: unknown) => {
    const { profileId } = profileRequest(raw)
    return service.history(profileId)
  })
}
