import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CALL_LOG_MAX_BYTES,
  CALL_LOG_ROTATED,
  ERROR_LOG_MAX_BYTES,
  ERROR_LOG_ROTATED,
  collapseProviderMessage,
  createLogWriter,
  redactProviderMessage,
  type LogRecord
} from './log-writer'

const tempDirs: string[] = []

async function writerAtTemp(overrides: Partial<Parameters<typeof createLogWriter>[0]> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sema-logs-'))
  tempDirs.push(dir)
  const warnings: string[] = []
  const writer = createLogWriter({
    dir,
    appVersion: '0.1.0',
    now: () => '2026-11-21T08:10:00.000Z',
    onWarning: (message) => warnings.push(message),
    ...overrides
  })
  return { dir, warnings, writer }
}

const record: LogRecord = {
  profileId: 'p1',
  surface: 'feedback',
  failureKind: null,
  endpointHost: 'api.example.com',
  model: 'deepseek-chat',
  httpStatus: null,
  providerMessage: null,
  elapsedMs: 4200
}

async function readLines(
  dir: string,
  name = 'llm-calls.jsonl'
): Promise<Record<string, unknown>[]> {
  const text = await readFile(join(dir, name), 'utf8')
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('log records', () => {
  it('writes exactly the settled fields and no key, header, body, or prompt fields', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall(record)

    const [line] = await readLines(dir)
    expect(Object.keys(line!).sort()).toEqual(
      [
        'appVersion',
        'elapsedMs',
        'endpointHost',
        'failureKind',
        'httpStatus',
        'model',
        'profileId',
        'providerMessage',
        'schemaVersion',
        'surface',
        'ts'
      ].sort()
    )
    expect(line).toMatchObject({
      schemaVersion: 1,
      ts: '2026-11-21T08:10:00.000Z',
      appVersion: '0.1.0',
      profileId: 'p1',
      surface: 'feedback',
      failureKind: null,
      endpointHost: 'api.example.com',
      model: 'deepseek-chat',
      httpStatus: null,
      providerMessage: null,
      elapsedMs: 4200
    })
  })

  it('writes safe run metadata without prompt or prose fields', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({
      ...record,
      feature: 'improvement',
      mode: 'improvement',
      promptVersion: '2026-11-29.1',
      inputUnits: 280,
      outputUnits: 38,
      finishReason: 'length'
    })

    const [line] = await readLines(dir)
    expect(line).toMatchObject({
      feature: 'improvement',
      mode: 'improvement',
      promptVersion: '2026-11-29.1',
      inputUnits: 280,
      outputUnits: 38,
      finishReason: 'length'
    })
    expect(Object.keys(line ?? {})).not.toEqual(
      expect.arrayContaining(['prompt', 'system', 'headers', 'requestBody', 'apiKey'])
    )
  })

  it('writes content-free dropped-note evidence without note or quote fields', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({
      ...record,
      feature: 'improvement',
      mode: 'improvement',
      droppedNotes: 2,
      droppedNoteEvidence: [
        { index: 0, script: 'han', similarity: 0.12 },
        { index: 1, script: 'latin', similarity: 0.44 }
      ]
    })

    const [line] = await readLines(dir)
    expect(line).toMatchObject({
      feature: 'improvement',
      mode: 'improvement',
      droppedNotes: 2,
      droppedNoteEvidence: [
        { index: 0, script: 'han', similarity: 0.12 },
        { index: 1, script: 'latin', similarity: 0.44 }
      ]
    })
    expect(Object.keys(line ?? {})).not.toEqual(
      expect.arrayContaining(['note', 'quote', 'notesL1', 'improvedText', 'sourceText'])
    )
  })

  it('accepts a null profile for a run outside any profile', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({ ...record, profileId: null, surface: 'second-opinion' })
    expect((await readLines(dir))[0]?.profileId).toBeNull()
  })

  it('writes failures to llm-errors.jsonl as well', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({ ...record, failureKind: 'auth', httpStatus: 401 })
    await writer.writeError({ ...record, failureKind: 'auth', httpStatus: 401 })

    expect((await readLines(dir))[0]?.failureKind).toBe('auth')
    expect((await readLines(dir, 'llm-errors.jsonl'))[0]?.httpStatus).toBe(401)
  })
})

describe('provider message hygiene', () => {
  it('redacts the run key and bearer/api-key shapes', () => {
    const message =
      'Bad key sk-live-123456789 in Authorization: Bearer abc.def and {"api_key":"supersecret"}'
    const redacted = redactProviderMessage(message, ['sk-live-123456789'])
    expect(redacted).not.toContain('sk-live-123456789')
    expect(redacted).not.toContain('abc.def')
    expect(redacted).not.toContain('supersecret')
    expect(redacted).toContain('[redacted]')
  })

  it('collapses all whitespace and caps the message at 300 characters', () => {
    expect(collapseProviderMessage('  a\n\t b   c  ')).toBe('a b c')
    const capped = redactProviderMessage('字'.repeat(400))
    expect(Array.from(capped)).toHaveLength(300)
  })

  it('redacts a custom run key carried on the record without serializing it', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({
      ...record,
      failureKind: 'server',
      providerMessage: 'the endpoint echoed custom-key-abc',
      secrets: ['custom-key-abc']
    })
    const [line] = await readLines(dir)
    expect(line?.providerMessage).not.toContain('custom-key-abc')
    expect(Object.keys(line ?? {})).not.toContain('secrets')
  })

  it('redacts and caps before writing the line', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall({
      ...record,
      failureKind: 'server',
      httpStatus: 500,
      providerMessage: `quota  sk-secret-999 ${'x'.repeat(500)}`
    })
    const [line] = await readLines(dir)
    expect(line?.providerMessage).not.toContain('sk-secret-999')
    expect(Array.from(String(line?.providerMessage))).toHaveLength(300)
  })
})

describe('rotation', () => {
  it('rename-rotates the call log at its size limit', async () => {
    const { dir, writer } = await writerAtTemp({ callMaxBytes: 220 })
    for (let index = 0; index < 6; index += 1) {
      await writer.writeCall({ ...record, elapsedMs: index })
    }

    const names = (await readdir(dir)).sort()
    expect(names).toContain('llm-calls.jsonl')
    expect(names).toContain('llm-calls.1.jsonl')
    expect(names.some((name) => name === 'llm-calls.2.jsonl')).toBe(true)
  })

  it('keeps at most three rotated call files and two error files', async () => {
    const { dir, writer } = await writerAtTemp({
      callMaxBytes: 120,
      errorMaxBytes: 120
    })
    for (let index = 0; index < 20; index += 1) {
      await writer.writeCall({ ...record, elapsedMs: index })
      await writer.writeError({ ...record, failureKind: 'invalid', elapsedMs: index })
    }

    const names = await readdir(dir)
    expect(names.filter((name) => /^llm-calls\.\d+\.jsonl$/.test(name)).sort()).toEqual([
      'llm-calls.1.jsonl',
      'llm-calls.2.jsonl',
      'llm-calls.3.jsonl'
    ])
    expect(names.filter((name) => /^llm-errors\.\d+\.jsonl$/.test(name)).sort()).toEqual([
      'llm-errors.1.jsonl',
      'llm-errors.2.jsonl'
    ])
  })

  it('rotates once even when the line itself is larger than the limit', async () => {
    const { dir, writer } = await writerAtTemp({ callMaxBytes: 20 })
    await writer.writeCall({ ...record, providerMessage: 'long '.repeat(100) })
    expect(await readLines(dir)).toHaveLength(1)
  })
})

describe('log row: info and clear', () => {
  it('reports both families, their limits, and the total size on disk', async () => {
    const { dir, writer } = await writerAtTemp()
    await writer.writeCall(record)
    await writer.writeError({ ...record, failureKind: 'auth' })

    const info = await writer.info()

    expect(info.files.map((file) => [file.id, file.name, file.maxBytes, file.rotated])).toEqual([
      ['calls', 'llm-calls.jsonl', CALL_LOG_MAX_BYTES, CALL_LOG_ROTATED],
      ['errors', 'llm-errors.jsonl', ERROR_LOG_MAX_BYTES, ERROR_LOG_ROTATED]
    ])
    const callBytes = (await stat(join(dir, 'llm-calls.jsonl'))).size
    const errorBytes = (await stat(join(dir, 'llm-errors.jsonl'))).size
    expect(info.files[0]?.totalBytes).toBe(callBytes)
    expect(info.files[1]?.totalBytes).toBe(errorBytes)
    expect(info.totalBytes).toBe(callBytes + errorBytes)
  })

  it('counts rotated segments in the family size', async () => {
    const { dir, writer } = await writerAtTemp({ callMaxBytes: 120 })
    for (let index = 0; index < 6; index += 1) {
      await writer.writeCall({ ...record, elapsedMs: index })
    }

    const names = (await readdir(dir)).filter((name) => /^llm-calls(\.\d+)?\.jsonl$/.test(name))
    const expected = (
      await Promise.all(names.map(async (name) => (await stat(join(dir, name))).size))
    ).reduce((sum, size) => sum + size, 0)
    const info = await writer.info()

    expect(names.length).toBeGreaterThan(1)
    expect(info.files[0]?.totalBytes).toBe(expected)
  })

  it('clears active and rotated segments, then appends normally again', async () => {
    const { dir, writer } = await writerAtTemp({ callMaxBytes: 120, errorMaxBytes: 120 })
    for (let index = 0; index < 12; index += 1) {
      await writer.writeCall({ ...record, elapsedMs: index })
      await writer.writeError({ ...record, failureKind: 'auth', elapsedMs: index })
    }
    await writeFile(join(dir, 'notes.txt'), 'keep me', 'utf8')

    await writer.clear()

    expect((await readdir(dir)).sort()).toEqual(['notes.txt'])
    expect(await writer.info()).toMatchObject({ totalBytes: 0 })

    await writer.writeCall({ ...record, elapsedMs: 99 })
    await writer.writeError({ ...record, failureKind: 'server', elapsedMs: 99 })
    expect((await readLines(dir)).map((line) => line.elapsedMs)).toEqual([99])
    expect((await readLines(dir, 'llm-errors.jsonl')).map((line) => line.elapsedMs)).toEqual([99])
    expect((await writer.info()).totalBytes).toBeGreaterThan(0)
  })

  it('waits for a queued write before clearing, so no line lands in a deleted file', async () => {
    const { dir, writer } = await writerAtTemp()
    const pending = writer.writeCall(record)

    await writer.clear()
    await pending

    expect(await writer.info()).toMatchObject({ totalBytes: 0 })
    expect((await readdir(dir)).filter((name) => name.startsWith('llm-'))).toEqual([])
  })
})

describe('non-fatal writes', () => {
  it('drops the line and keeps the call when the disk write fails', async () => {
    const { writer, warnings } = await writerAtTemp({
      append: () =>
        Promise.reject(
          Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
        )
    })

    await expect(writer.writeCall(record)).resolves.toBeUndefined()
    await expect(writer.writeError({ ...record, failureKind: 'server' })).resolves.toBeUndefined()
    expect(
      warnings.some((warning) => warning.includes('ENOSPC') || warning.includes('no space'))
    ).toBe(true)
  })

  it('serializes writes so lines never interleave', async () => {
    const { dir, writer } = await writerAtTemp()
    await Promise.all(
      Array.from({ length: 10 }, (_, index) => writer.writeCall({ ...record, elapsedMs: index }))
    )
    const elapsed = (await readLines(dir)).map((line) => line.elapsedMs)
    expect(elapsed).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('does not create the log directory until the first line', async () => {
    const { dir } = await writerAtTemp()
    await expect(readdir(join(dir))).resolves.toEqual([])
    await writeFile(join(dir, '.keep'), '', 'utf8')
  })
})
