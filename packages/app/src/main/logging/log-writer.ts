import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ImprovementNoteEvidence, LogFileInfo, LogsInfo, RunFailureKind } from '@sema/shared'

/**
 * One `O_APPEND` log writer in main (docs/design/llm-call-states.md:157-171).
 *
 * `userData/logs/llm-calls.jsonl` holds one line per run, 5 MB × 3 rename-
 * rotated; `llm-errors.jsonl` holds failures, 2 MB × 2. Keys, headers, request
 * bodies, and prompts have no field — unrepresentable means unleakable. A full
 * disk drops the line; the call lives, so every write is queued and non-fatal.
 */
export const LOG_SCHEMA_VERSION = 1

export type LogSurface =
  | 'feedback'
  | 'discussion'
  | 'second-opinion'
  | 'shadow-judge'
  | 'topics'
  | 'drills'
  | 'probe'
  | 'settings'

export interface LogRecord {
  profileId: string | null
  surface: LogSurface
  failureKind: RunFailureKind | null
  /** URL host only, never the full URL, path, or query. */
  endpointHost: string | null
  model: string
  httpStatus: number | null
  /** Redacted, whitespace-collapsed, ≤ 300 characters. */
  providerMessage: string | null
  /** The run's key, when one was read; never serialized, only redacted out. */
  secrets?: readonly string[]
  elapsedMs: number
  /**
   * Safe run metadata. These are counts, ids, and provider reasons only; there
   * is deliberately no field for prompts, source text, headers, or keys.
   */
  feature?: string
  mode?: string
  promptVersion?: string
  inputUnits?: number
  outputUnits?: number
  finishReason?: string | null
  /**
   * Improvement only: teaching notes withheld because their quotes exist in
   * neither the draft nor the model text. A count, never the notes.
   */
  droppedNotes?: number
  /** Content-free per-note diagnostics; capped, script tags and numbers only. */
  droppedNoteEvidence?: readonly ImprovementNoteEvidence[]
}

export interface LogWriter {
  writeCall(record: LogRecord): Promise<void>
  writeError(record: LogRecord): Promise<void>
  /** Active + rotated sizes for the Settings log row. */
  info(): Promise<LogsInfo>
  /** Removes every segment; future appends recreate the files. */
  clear(): Promise<void>
}

export interface LogWriterOptions {
  dir: string
  appVersion: string
  now?: () => string
  /** Injected for tests and for one obvious seam at the filesystem boundary. */
  append?: (path: string, data: string) => Promise<void>
  onWarning?: (message: string) => void
  callMaxBytes?: number
  errorMaxBytes?: number
}

export const CALL_LOG_MAX_BYTES = 5 * 1024 * 1024
export const CALL_LOG_ROTATED = 3
export const ERROR_LOG_MAX_BYTES = 2 * 1024 * 1024
export const ERROR_LOG_ROTATED = 2
export const PROVIDER_MESSAGE_MAX = 300

export const CALL_LOG_NAME = 'llm-calls.jsonl'
export const ERROR_LOG_NAME = 'llm-errors.jsonl'

/** Collapses every run of whitespace into one space and trims the ends. */
export function collapseProviderMessage(message: string): string {
  return message.replace(/\s+/gu, ' ').trim()
}

/**
 * Removes the run's key plus generic bearer/API-key shapes, then collapses and
 * caps. Generic patterns stay deliberately broad: a provider echoing an auth
 * header or a JSON body must not leak it through the error log.
 */
export function redactProviderMessage(message: string, secrets: readonly string[] = []): string {
  let redacted = message
  for (const secret of secrets) {
    if (!secret) continue
    redacted = redacted.split(secret).join('[redacted]')
  }

  redacted = redacted
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/giu, '$1 [redacted]')
    .replace(/sk-[A-Za-z0-9_-]{6,}/gu, '[redacted]')
    .replace(
      /(["']?(?:api[_-]?key|x-api-key|authorization|access[_-]?token)["']?\s*[:=]\s*["']?)[^"'\s,}]+/giu,
      '$1[redacted]'
    )

  const collapsed = collapseProviderMessage(redacted)
  return Array.from(collapsed).slice(0, PROVIDER_MESSAGE_MAX).join('')
}

function fileLines(name: string, rotated: number): string[] {
  return [
    name,
    ...Array.from({ length: rotated }, (_, index) => {
      const suffix = `.${index + 1}`
      return name.replace(/\.jsonl$/u, `${suffix}.jsonl`)
    })
  ]
}

export function createLogWriter(options: LogWriterOptions): LogWriter {
  const now = options.now ?? (() => new Date().toISOString())
  const append = options.append ?? ((path, data) => appendFile(path, data, 'utf8'))
  const onWarning = options.onWarning ?? ((message: string) => console.warn(message))
  const callMaxBytes = options.callMaxBytes ?? CALL_LOG_MAX_BYTES
  const errorMaxBytes = options.errorMaxBytes ?? ERROR_LOG_MAX_BYTES
  let queue: Promise<void> = Promise.resolve()

  async function rotateIfNeeded(
    path: string,
    nextBytes: number,
    maxBytes: number,
    rotated: number
  ): Promise<void> {
    let size: number
    try {
      size = (await stat(path)).size
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    if (size === 0 || size + nextBytes <= maxBytes) return

    const names = fileLines(basename(path), rotated)
    const directory = dirname(path)
    // Delete the oldest, then walk backwards so a rename never overwrites a
    // file that has not moved yet.
    await renameOrDrop(join(directory, names[rotated]!), null)
    for (let index = rotated - 1; index >= 1; index -= 1) {
      await renameOrDrop(join(directory, names[index]!), join(directory, names[index + 1]!))
    }
    await renameOrDrop(path, join(directory, names[1]!))
  }

  async function renameOrDrop(from: string, to: string | null): Promise<void> {
    if (to === null) {
      await rm(from, { force: true })
      return
    }
    try {
      await rename(from, to)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  async function writeLine(
    name: string,
    rotated: number,
    maxBytes: number,
    record: LogRecord
  ): Promise<void> {
    const line = `${JSON.stringify({
      schemaVersion: LOG_SCHEMA_VERSION,
      ts: now(),
      appVersion: options.appVersion,
      profileId: record.profileId,
      surface: record.surface,
      failureKind: record.failureKind,
      endpointHost: record.endpointHost,
      model: record.model,
      httpStatus: record.httpStatus,
      providerMessage:
        record.providerMessage === null
          ? null
          : redactProviderMessage(record.providerMessage, record.secrets ?? []),
      elapsedMs: record.elapsedMs,
      ...(record.feature !== undefined ? { feature: record.feature } : {}),
      ...(record.mode !== undefined ? { mode: record.mode } : {}),
      ...(record.promptVersion !== undefined ? { promptVersion: record.promptVersion } : {}),
      ...(record.inputUnits !== undefined ? { inputUnits: record.inputUnits } : {}),
      ...(record.outputUnits !== undefined ? { outputUnits: record.outputUnits } : {}),
      ...(record.finishReason !== undefined ? { finishReason: record.finishReason } : {}),
      ...(record.droppedNotes !== undefined ? { droppedNotes: record.droppedNotes } : {}),
      ...(record.droppedNoteEvidence !== undefined
        ? {
            droppedNoteEvidence: record.droppedNoteEvidence.map(
              ({ index, script, similarity }) => ({
                index,
                script,
                similarity
              })
            )
          }
        : {})
    })}\n`

    const path = join(options.dir, name)
    await mkdir(options.dir, { recursive: true })
    await rotateIfNeeded(path, Buffer.byteLength(line, 'utf8'), maxBytes, rotated)
    await append(path, line)
  }

  function enqueue(task: () => Promise<void>): Promise<void> {
    return enqueueStrict(task).catch((error: unknown) => {
      onWarning(`log line dropped: ${(error as Error).message}`)
    })
  }

  /**
   * Strict tasks share the write queue but surface their errors: a failed
   * clear must reach the renderer, unlike a dropped line. The queue itself
   * always recovers so one failure does not stop later appends.
   */
  function enqueueStrict<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task)
    queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async function familyInfo(
    id: LogFileInfo['id'],
    name: string,
    maxBytes: number,
    rotated: number
  ): Promise<LogFileInfo> {
    const totalBytes = (
      await Promise.all(
        fileLines(name, rotated).map(async (segment) => {
          try {
            return (await stat(join(options.dir, segment))).size
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
            throw error
          }
        })
      )
    ).reduce((sum, size) => sum + size, 0)

    return { id, name, maxBytes, rotated, totalBytes }
  }

  return {
    writeCall(record) {
      return enqueue(() => writeLine(CALL_LOG_NAME, CALL_LOG_ROTATED, callMaxBytes, record))
    },
    writeError(record) {
      return enqueue(() => writeLine(ERROR_LOG_NAME, ERROR_LOG_ROTATED, errorMaxBytes, record))
    },
    info() {
      return enqueueStrict(async () => {
        const files = [
          await familyInfo('calls', CALL_LOG_NAME, callMaxBytes, CALL_LOG_ROTATED),
          await familyInfo('errors', ERROR_LOG_NAME, errorMaxBytes, ERROR_LOG_ROTATED)
        ]
        return { files, totalBytes: files.reduce((sum, file) => sum + file.totalBytes, 0) }
      })
    },
    clear() {
      return enqueueStrict(async () => {
        // This writer appends with O_APPEND per line, so it holds no long-lived
        // handle that could keep writing into a deleted inode. Waiting for the
        // queue and deleting every segment is the safe equivalent of closing,
        // deleting, and reopening; the next line recreates its file.
        const segments = [
          ...fileLines(CALL_LOG_NAME, CALL_LOG_ROTATED),
          ...fileLines(ERROR_LOG_NAME, ERROR_LOG_ROTATED)
        ]
        await Promise.all(segments.map((name) => rm(join(options.dir, name), { force: true })))
      })
    }
  }
}
