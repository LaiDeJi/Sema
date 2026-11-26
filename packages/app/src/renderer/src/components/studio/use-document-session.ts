import { useCallback, useEffect, useRef, useState } from 'react'
import {
  countWritingUnits,
  extractTextFromTipTap,
  type Document,
  type DocumentCreateDraft,
  type DocumentFromTopicDraft,
  type DocumentRunSettings,
  type TipTapDocument
} from '@sema/shared'

/** Short debounce: the draft is small, and a surface switch flushes anyway. */
export const AUTOSAVE_DEBOUNCE_MS = 600

export type DocumentSessionStatus = 'loading' | 'ready' | 'error'

export interface DocumentSessionState {
  status: DocumentSessionStatus
  document: Document | null
  /** Live count against `document.meta.targetWords`, in its `unit`. */
  wordCount: number
}

interface PendingSave {
  profileId: string
  documentId: string
  working: TipTapDocument
}

interface SessionRef {
  profileId: string
  documentId: string | null
  unit: Document['meta']['unit']
}

export interface DocumentSession extends DocumentSessionState {
  create: (draft: DocumentCreateDraft) => Promise<Document>
  /** `用这篇` / `继续写`: main returns the one document for this topic key. */
  openOrCreateFromTopic: (draft: DocumentFromTopicDraft) => Promise<Document>
  /** `继续写`: opens one existing document instead of the newest draft. */
  open: (documentId: string) => Promise<Document | null>
  /** Called from the editor's onUpdate; schedules an autosave. */
  updateWorking: (working: TipTapDocument) => void
  /** Saves the footer's model/effort override for this writing. */
  updateRunSettings: (settings: DocumentRunSettings) => Promise<void>
  reload: () => void
  /** Writes the pending draft now; a feedback run must review the saved text. */
  flush: () => Promise<void>
  /** Re-reads the open document after a settle to pick up the new version. */
  refresh: () => Promise<Document | null>
}

function countFor(document: Document, working: TipTapDocument): number {
  return countWritingUnits(extractTextFromTipTap(working), document.meta.unit)
}

/**
 * The studio's document session. Main owns the only durable copy; this hook
 * caches the open document, debounces `documents:saveWorking`, and flushes on
 * profile change and unmount so a surface switch cannot drop keystrokes.
 */
export function useDocumentSession(profileId: string): DocumentSession {
  const [internal, setInternal] = useState<DocumentSessionState & { profileId: string }>({
    profileId,
    status: 'loading',
    document: null,
    wordCount: 0
  })
  const [reloadToken, setReloadToken] = useState(0)
  const sessionRef = useRef<SessionRef>({ profileId, documentId: null, unit: 'word' })
  const pendingRef = useRef<PendingSave | null>(null)
  const timerRef = useRef<number | null>(null)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const mountedRef = useRef(true)
  /** Invalidates an in-flight list/get when a create or reload wins the race. */
  const loadTokenRef = useRef(0)

  // A profile switch shows the loading state at once without an effect-driven
  // setState; the load below replaces the state when the new profile answers.
  const state: DocumentSessionState =
    internal.profileId === profileId
      ? internal
      : { status: 'loading', document: null, wordCount: 0 }

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  /** Writes the newest pending draft, serialized behind any in-flight save. */
  const persist = useCallback((): Promise<void> => {
    clearTimer()
    const pending = pendingRef.current
    pendingRef.current = null
    if (!pending) return queueRef.current

    const run = queueRef.current.then(async () => {
      try {
        const saved = await window.sema.documents.saveWorking(
          pending.profileId,
          pending.documentId,
          pending.working
        )
        const session = sessionRef.current
        if (
          mountedRef.current &&
          session.profileId === pending.profileId &&
          session.documentId === saved.id
        ) {
          setInternal((current) =>
            current.document?.id === saved.id ? { ...current, document: saved } : current
          )
        }
      } catch {
        // Keep the text alive: the next autosave or flush retries unless a
        // newer draft has already replaced this one.
        if (pendingRef.current === null) pendingRef.current = pending
      }
    })
    queueRef.current = run
    return run
  }, [clearTimer])

  const schedule = useCallback(
    (working: TipTapDocument) => {
      const session = sessionRef.current
      if (session.documentId === null) return

      pendingRef.current = {
        profileId: session.profileId,
        documentId: session.documentId,
        working
      }
      clearTimer()
      timerRef.current = window.setTimeout(() => {
        void persist()
      }, AUTOSAVE_DEBOUNCE_MS)
    },
    [clearTimer, persist]
  )

  const updateWorking = useCallback(
    (working: TipTapDocument) => {
      const session = sessionRef.current
      if (session.documentId === null) return

      setInternal((current) =>
        current.document
          ? {
              ...current,
              wordCount: countWritingUnits(extractTextFromTipTap(working), session.unit)
            }
          : current
      )
      schedule(working)
    },
    [schedule]
  )

  const updateRunSettings = useCallback(async (settings: DocumentRunSettings): Promise<void> => {
    const session = sessionRef.current
    const documentId = session.documentId
    if (documentId === null) return

    const run = queueRef.current.then(async () => {
      const saved = await window.sema.documents.updateRunSettings(
        session.profileId,
        documentId,
        settings
      )
      if (!mountedRef.current) return
      if (
        sessionRef.current.profileId === session.profileId &&
        sessionRef.current.documentId === documentId
      ) {
        setInternal((current) =>
          current.document?.id === saved.id ? { ...current, document: saved } : current
        )
      }
    })
    queueRef.current = run.then(
      () => undefined,
      () => undefined
    )
    await run
  }, [])

  /** Switches the session to one document main just returned. */
  const adopt = useCallback(
    (document: Document): void => {
      loadTokenRef.current += 1
      clearTimer()
      sessionRef.current = {
        profileId,
        documentId: document.id,
        unit: document.meta.unit
      }
      setInternal({
        profileId,
        status: 'ready',
        document,
        wordCount: countFor(document, document.working)
      })
    },
    [clearTimer, profileId]
  )

  const create = useCallback(
    async (draft: DocumentCreateDraft): Promise<Document> => {
      // Never leave an older document's last keystrokes for after the switch.
      await persist()
      const created = await window.sema.documents.create(profileId, draft)
      adopt(created)
      return created
    },
    [adopt, persist, profileId]
  )

  const openOrCreateFromTopic = useCallback(
    async (draft: DocumentFromTopicDraft): Promise<Document> => {
      await persist()
      const document = await window.sema.documents.openOrCreateFromTopic(profileId, draft)
      adopt(document)
      return document
    },
    [adopt, persist, profileId]
  )

  const open = useCallback(
    async (documentId: string): Promise<Document | null> => {
      await persist()
      try {
        const document = await window.sema.documents.get(profileId, documentId)
        adopt(document)
        return document
      } catch {
        if (mountedRef.current) {
          setInternal({ profileId, status: 'error', document: null, wordCount: 0 })
        }
        return null
      }
    },
    [adopt, persist, profileId]
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      void persist()
    }
  }, [persist])

  useEffect(() => {
    let active = true
    const token = loadTokenRef.current + 1
    loadTokenRef.current = token
    sessionRef.current = { profileId, documentId: null, unit: 'word' }

    void (async () => {
      try {
        // The only creation path in #19 has no document list, so reopening the
        // newest draft after a restart is the way back to the last writing.
        const documents = await window.sema.documents.list(profileId)
        if (!active || token !== loadTokenRef.current) return
        const newest = documents[0]
        const document = newest ? await window.sema.documents.get(profileId, newest.id) : null
        if (!active || token !== loadTokenRef.current) return

        sessionRef.current = {
          profileId,
          documentId: document?.id ?? null,
          unit: document?.meta.unit ?? 'word'
        }
        setInternal({
          profileId,
          status: 'ready',
          document,
          wordCount: document ? countFor(document, document.working) : 0
        })
      } catch {
        if (active && token === loadTokenRef.current) {
          setInternal({ profileId, status: 'error', document: null, wordCount: 0 })
        }
      }
    })()

    return () => {
      active = false
      clearTimer()
      void persist()
    }
  }, [clearTimer, persist, profileId, reloadToken])

  const reload = useCallback(() => {
    setInternal({ profileId, status: 'loading', document: null, wordCount: 0 })
    setReloadToken((token) => token + 1)
  }, [profileId])

  const flush = useCallback(async (): Promise<void> => {
    await persist()
  }, [persist])

  const refresh = useCallback(async (): Promise<Document | null> => {
    await persist()
    const session = sessionRef.current
    if (session.profileId !== profileId || session.documentId === null) return null

    try {
      const fresh = await window.sema.documents.get(profileId, session.documentId)
      if (sessionRef.current.documentId !== fresh.id) return fresh
      sessionRef.current = {
        profileId,
        documentId: fresh.id,
        unit: fresh.meta.unit
      }
      setInternal((current) =>
        current.document?.id === fresh.id
          ? {
              ...current,
              document: fresh,
              wordCount: countFor(fresh, fresh.working)
            }
          : current
      )
      return fresh
    } catch {
      return null
    }
  }, [persist, profileId])

  return {
    ...state,
    create,
    openOrCreateFromTopic,
    open,
    updateWorking,
    updateRunSettings,
    reload,
    flush,
    refresh
  }
}
