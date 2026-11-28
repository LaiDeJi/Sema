import { BrowserWindow, ipcMain } from 'electron'
import { DrillLengthSchema, DrillScopeSchema, IPC, type DrillJudgeState } from '@sema/shared'
import type { DrillService } from './drill-service'
import type { DrillCancelOptions, DrillFinishOptions } from './drill-service'
import { objectBody, requiredBoolean, requiredString } from '../ipc-args'
import { observeRun } from '../runs/activity'

/**
 * The drill surface's typed IPC. Every payload is validated before the service
 * reads a journal, calls a model, or writes a record; the renderer never
 * receives a path and never builds a prompt.
 */

/**
 * main → renderer; every judge transition, including a terminal verdict, so a
 * surface left mid-call can reattach. Wire as `onJudgeChanged` in main's
 * `createDrillService` deps.
 */
export function broadcastDrillJudge(state: DrillJudgeState): void {
  observeRun('drill-judge', state, (published) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.drillsJudgeChanged, published)
    }
  })
}

/** An answer may be empty: deleting everything is still an answer to judge. */
function requiredAnswer(value: unknown): string {
  if (typeof value !== 'string') throw new Error('drill-answer-invalid')
  return value
}

/** The narrow reads take a bare id or the same body as the other drill calls. */
function idFrom(raw: unknown, field: 'profileId' | 'runId', code: string): string {
  if (typeof raw === 'string') return requiredString(raw, code)
  const body = objectBody(raw, 'drills-request-invalid')
  return requiredString(body[field], code)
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

function roundStateOptions(raw: unknown): { profileId: string; sessionId?: string } {
  const body = objectBody(raw, 'drills-request-invalid')
  const request: { profileId: string; sessionId?: string } = {
    profileId: requiredString(body['profileId'], 'profile-id-invalid')
  }
  if (body['sessionId'] !== undefined && body['sessionId'] !== null) {
    request.sessionId = requiredString(body['sessionId'], 'drill-session-id-invalid')
  }
  return request
}

export function registerDrillsIpc(service: DrillService): void {
  ipcMain.handle(IPC.drillsPreview, (_event, raw: unknown) => service.preview(scopeLengthBody(raw)))
  ipcMain.handle(IPC.drillsStart, (_event, raw: unknown) => service.start(scopeLengthBody(raw)))
  ipcMain.handle(IPC.drillsCancel, (_event, raw: unknown) => service.cancel(cancelOptions(raw)))
  ipcMain.handle(IPC.drillsGenerationState, (_event, raw: unknown) =>
    service.generationState(idFrom(raw, 'profileId', 'profile-id-invalid'))
  )
  ipcMain.handle(IPC.drillsRoundState, (_event, raw: unknown) =>
    service.roundState(roundStateOptions(raw))
  )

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
  ipcMain.handle(IPC.drillsJudgeState, (_event, raw: unknown) =>
    service.judgeState(idFrom(raw, 'runId', 'run-id-invalid'))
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
