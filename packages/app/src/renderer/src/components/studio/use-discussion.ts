import { useCallback, useEffect, useRef, useState } from 'react'
import type { DiscussionState } from '@sema/shared'

export interface DiscussionSession {
  run: DiscussionState | null
  hydrated: boolean
  /** Sends a new question, or retries the latest unanswered one when omitted. */
  start: (question?: string) => Promise<void>
  cancel: () => Promise<void>
}

export interface DiscussionIdentity {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
}

interface LoadedDiscussion {
  key: string | null
  state: DiscussionState | null
  hydrated: boolean
}

function identityKey(identity: DiscussionIdentity | null): string | null {
  if (!identity) return null
  return [
    identity.profileId,
    identity.documentId,
    identity.documentVersionId,
    identity.issueId
  ].join('\u0000')
}

function requestFor(identity: DiscussionIdentity): {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
} {
  return {
    profileId: identity.profileId,
    documentId: identity.documentId,
    documentVersionId: identity.documentVersionId,
    issueId: identity.issueId
  }
}

/**
 * One issue's live follow-up state. Main owns the run, so hiding the thread or
 * navigating away never cancels it; reopening rehydrates with `state`. The
 * question and answer themselves are persisted on the reviewed version; this
 * hook only refreshes the document so the saved thread appears.
 */
export function useIssueDiscussion(
  identity: DiscussionIdentity | null,
  onDocumentChanged?: () => void
): DiscussionSession {
  const key = identityKey(identity)
  const [loaded, setLoaded] = useState<LoadedDiscussion>({
    key: null,
    state: null,
    hydrated: false
  })
  const identityRef = useRef(identity)
  const eventSeenRef = useRef(false)
  const announcedRunsRef = useRef(new Set<string>())
  const refreshRef = useRef(onDocumentChanged)

  useEffect(() => {
    identityRef.current = identity
  }, [identity])

  useEffect(() => {
    refreshRef.current = onDocumentChanged
  }, [onDocumentChanged])

  const run = loaded.key === key ? loaded.state : null
  const hydrated = key === null ? true : loaded.key === key && loaded.hydrated

  useEffect(() => {
    return window.sema.discussion.onChanged((state) => {
      const current = identityRef.current
      if (!current || identityKey(current) === null) return
      if (
        state.profileId !== current.profileId ||
        state.documentId !== current.documentId ||
        state.documentVersionId !== current.documentVersionId ||
        state.issueId !== current.issueId
      ) {
        return
      }
      const stateKey = identityKey(current)
      eventSeenRef.current = true
      setLoaded({ key: stateKey, state, hydrated: true })
      if (state.status !== 'running' && !announcedRunsRef.current.has(state.runId)) {
        announcedRunsRef.current.add(state.runId)
        void refreshRef.current?.()
      }
    })
  }, [])

  useEffect(() => {
    eventSeenRef.current = false
    const current = identityRef.current
    if (!current || key === null) return

    let active = true
    void window.sema.discussion
      .state(requestFor(current))
      .then((state) => {
        if (!active || eventSeenRef.current) return
        setLoaded({ key, state, hydrated: true })
        if (state && state.status !== 'running' && !announcedRunsRef.current.has(state.runId)) {
          announcedRunsRef.current.add(state.runId)
          void refreshRef.current?.()
        }
      })
      .catch(() => {
        if (active) setLoaded({ key, state: null, hydrated: true })
      })

    return () => {
      active = false
    }
    // The key captures all four ids; the object identity may change per render.
  }, [key])

  const start = useCallback(async (question?: string): Promise<void> => {
    const current = identityRef.current
    if (!current) return
    const request = {
      ...requestFor(current),
      ...(question !== undefined && question.trim().length > 0 ? { question: question.trim() } : {})
    }
    const started = await window.sema.discussion.start(request)
    if (!eventSeenRef.current) {
      setLoaded({ key: identityKey(current), state: started, hydrated: true })
    }
    // The question is durable before start resolves; read it back so the
    // thread and composer never race the draft autosave.
    await Promise.resolve(refreshRef.current?.())
  }, [])

  const cancel = useCallback(async (): Promise<void> => {
    const current = identityRef.current
    if (!current || !run) return
    const cancelled = await window.sema.discussion.cancel({
      ...requestFor(current),
      runId: run.runId
    })
    if (!eventSeenRef.current) {
      setLoaded({ key: identityKey(current), state: cancelled, hydrated: true })
    }
  }, [run])

  return { run, hydrated, start, cancel }
}
