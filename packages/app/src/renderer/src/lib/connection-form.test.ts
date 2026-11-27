import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import type { ConnectionView, ProbeResult } from '@sema/shared'
import {
  emptyAdvancedDraft,
  advancedDraftFromConnection,
  advancedDraftHasData,
  advancedDraftMatchesConnection,
  draftReasoningEffort,
  normalizeDraftEffortForModel,
  parseAdvancedDraft,
  probeCopy,
  withReasoningEffort
} from './connection-form'

const connection: ConnectionView = {
  name: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  resolvedBaseUrl: null,
  modelId: 'deepseek-chat',
  verifiedAt: null,
  headers: { 'X-Tenant': 'sema' },
  requestBody: { temperature: 0.2 },
  providerOptions: { reasoningEffort: 'low' },
  quirks: 'json-object',
  verified: false,
  requiresKey: true,
  hasKey: true
}

describe('advanced connection draft', () => {
  it('starts empty', () => {
    const draft = emptyAdvancedDraft()
    expect(draft.headers).toEqual([])
    expect(draft.requestBody).toBe('')
    expect(draft.providerOptions).toBe('')
    expect(draft.quirks).toBe('default')
    expect(advancedDraftHasData(draft)).toBe(false)
  })

  it('prefills from a saved record and round-trips through the parser', () => {
    const draft = advancedDraftFromConnection(connection)
    expect(draft.headers).toMatchObject([{ name: 'X-Tenant', value: 'sema' }])
    expect(draft.quirks).toBe('json-object')

    expect(parseAdvancedDraft(draft)).toEqual({
      ok: true,
      value: {
        headers: { 'X-Tenant': 'sema' },
        requestBody: { temperature: 0.2 },
        providerOptions: { reasoningEffort: 'low' },
        quirks: 'json-object'
      }
    })
  })

  it('drops empty rows and blank JSON, and omits an explicit default quirk', () => {
    const draft = {
      ...emptyAdvancedDraft(),
      headers: [
        { id: 'a', name: '  ', value: '  ' },
        { id: 'b', name: ' X-Tenant ', value: 'sema' }
      ],
      quirks: 'default' as const
    }

    expect(parseAdvancedDraft(draft)).toEqual({
      ok: true,
      value: { headers: { 'X-Tenant': 'sema' } }
    })
  })

  it('rejects invalid JSON and names the field that owns it', () => {
    expect(parseAdvancedDraft({ ...emptyAdvancedDraft(), requestBody: '{"temperature":' })).toEqual(
      {
        ok: false,
        error: { field: 'requestBody', kind: 'json' }
      }
    )
    expect(parseAdvancedDraft({ ...emptyAdvancedDraft(), providerOptions: '[1,2]' })).toEqual({
      ok: false,
      error: { field: 'providerOptions', kind: 'json' }
    })
  })

  it('rejects a reserved request-body key', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        requestBody: '{"temperature":0.2,"messages":[]}'
      })
    ).toEqual({
      ok: false,
      error: { field: 'requestBody', kind: 'reserved', key: 'messages' }
    })
  })

  it('reports the first bad header row, case-insensitive duplicates included', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [
          { id: 'a', name: 'X-Tenant', value: 'sema' },
          { id: 'b', name: 'Bad Name', value: 'x' }
        ]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 1, kind: 'name', name: 'Bad Name' }
    })

    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [
          { id: 'a', name: 'X-Tenant', value: 'sema' },
          { id: 'b', name: 'x-tenant', value: 'again' }
        ]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 1, kind: 'duplicate', name: 'x-tenant' }
    })
  })

  it('points an owned header at the API-key field', () => {
    expect(
      parseAdvancedDraft({
        ...emptyAdvancedDraft(),
        headers: [{ id: 'a', name: 'Authorization', value: 'Bearer nope' }]
      })
    ).toEqual({
      ok: false,
      error: { field: 'headers', index: 0, kind: 'protected', name: 'Authorization' }
    })
  })

  it('detects real data, including only a non-default quirk', () => {
    expect(advancedDraftHasData({ ...emptyAdvancedDraft(), quirks: 'json-object' })).toBe(true)
    expect(advancedDraftHasData({ ...emptyAdvancedDraft(), requestBody: '  ' })).toBe(false)
  })

  it('compares parsed data to the saved record without depending on formatting or key order', () => {
    const draft = advancedDraftFromConnection(connection)
    expect(advancedDraftMatchesConnection(draft, connection)).toBe(true)

    const reformatted = {
      ...draft,
      requestBody: '{\n  "temperature": 0.2\n}'
    }
    expect(advancedDraftMatchesConnection(reformatted, connection)).toBe(true)

    expect(
      advancedDraftMatchesConnection(
        { ...draft, providerOptions: '{"reasoningEffort":"high"}' },
        connection
      )
    ).toBe(false)
    expect(advancedDraftMatchesConnection(draft, null)).toBe(false)
    expect(advancedDraftMatchesConnection({ ...draft, requestBody: '{oops}' }, connection)).toBe(
      false
    )
  })

  it('clears all four fields', () => {
    const cleared = emptyAdvancedDraft()
    expect(cleared).toEqual({ ...emptyAdvancedDraft(), headers: [] })
  })
})

describe('app-wide effort in the connection draft', () => {
  it('reads the picker value from providerOptions', () => {
    expect(draftReasoningEffort(advancedDraftFromConnection(connection))).toBe('low')
    expect(draftReasoningEffort(emptyAdvancedDraft())).toBeUndefined()
  })

  it('writes and clears reasoningEffort without losing other options', () => {
    const draft = {
      ...emptyAdvancedDraft(),
      providerOptions: '{\n  "temperature": 0.2,\n  "reasoningEffort": "low"\n}'
    }

    expect(parseAdvancedDraft(withReasoningEffort(draft, 'xhigh'))).toMatchObject({
      ok: true,
      value: { providerOptions: { temperature: 0.2, reasoningEffort: 'xhigh' } }
    })
    expect(parseAdvancedDraft(withReasoningEffort(draft, undefined))).toMatchObject({
      ok: true,
      value: { providerOptions: { temperature: 0.2 } }
    })
  })

  it('leaves invalid provider-options JSON to the advanced field', () => {
    const draft = { ...emptyAdvancedDraft(), providerOptions: '{oops}' }
    expect(withReasoningEffort(draft, 'high')).toBe(draft)
    expect(draftReasoningEffort(draft)).toBeUndefined()
  })

  it('drops an effort the newly chosen model does not declare', () => {
    const draft = withReasoningEffort(emptyAdvancedDraft(), 'high')

    expect(draftReasoningEffort(normalizeDraftEffortForModel(draft, 'gpt-5'))).toBe('high')
    expect(draftReasoningEffort(normalizeDraftEffortForModel(draft, 'gpt-4o'))).toBeUndefined()
    expect(draftReasoningEffort(normalizeDraftEffortForModel(draft, 'custom-model'))).toBe('high')
  })

  it('saves no stale reasoningEffort when a probe auto-selects a model', () => {
    // Regression: a saved gpt-5 connection with an effort the model does not
    // declare. Save probes, auto-selects gpt-5, and must persist the normalized
    // draft — not the pre-probe providerOptions captured at render time.
    const savedDraft = advancedDraftFromConnection({
      ...connection,
      providerOptions: { temperature: 0.2, reasoningEffort: 'xhigh' }
    })
    expect(draftReasoningEffort(savedDraft)).toBe('xhigh')

    const afterAutoSelect = normalizeDraftEffortForModel(savedDraft, 'gpt-5')
    const payload = parseAdvancedDraft(afterAutoSelect)

    expect(payload.ok).toBe(true)
    if (payload.ok) {
      // This is the providerOptions the save payload spreads into the record.
      expect(payload.value.providerOptions).not.toHaveProperty('reasoningEffort')
      expect(payload.value.providerOptions).toEqual({ temperature: 0.2 })
    }
  })
})

describe('probe copy', () => {
  const t = ((key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key) as unknown as TFunction

  it('gives the saved form one message per probe kind', () => {
    expect(probeCopy({ kind: 'ok', models: ['a', 'b'], resolvedBaseUrl: null }, t)).toEqual({
      text: 'connection.modelsVerified:{"count":2}',
      tone: 'info',
      field: null
    })
    expect(probeCopy({ kind: 'auth', status: 401 }, t).tone).toBe('error')
    expect(probeCopy({ kind: 'not-found', status: 404 }, t).text).toBe('connection.errorNotFound')
    expect(probeCopy({ kind: 'unreachable' }, t).text).toBe('connection.errorUnreachable')
    expect(probeCopy({ kind: 'timeout' }, t).text).toBe('connection.errorTimeout')
    expect(probeCopy({ kind: 'http', status: 500 }, t).text).toBe(
      'connection.errorHttp:{"status":500}'
    )
    expect(probeCopy({ kind: 'empty', resolvedBaseUrl: null }, t).tone).toBe('info')
  })

  it('names the inline field for an invalid URL or missing key', () => {
    const invalid: ProbeResult = { kind: 'invalid-url', reason: 'scheme' }
    expect(probeCopy(invalid, t).field).toBe('url')
    expect(probeCopy({ kind: 'missing-key' }, t).field).toBe('key')
  })
})
