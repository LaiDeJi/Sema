import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type ConnectionView,
  type DiscussionState,
  type DrillGenerationState,
  type DrillJudgeState,
  type JournalChanged,
  type RunState,
  type SecondOpinionState,
  type SemaApi,
  type ModelTextAttemptNoteState,
  type ModelTextRunState,
  type ShadowJudgeState,
  type TopicRunState
} from '@sema/shared'

const api: SemaApi = {
  appInfo: () => ipcRenderer.invoke(IPC.appInfo),
  connection: {
    get: () => ipcRenderer.invoke(IPC.connectionGet),
    probe: (request) => ipcRenderer.invoke(IPC.connectionProbe, request),
    save: (draft) => ipcRenderer.invoke(IPC.connectionSave, draft),
    cacheModels: (request) => ipcRenderer.invoke(IPC.connectionCacheModels, request),
    ensureCatalog: (request) => ipcRenderer.invoke(IPC.connectionEnsureCatalog, request),
    verify: () => ipcRenderer.invoke(IPC.connectionVerify),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, view: ConnectionView): void => listener(view)
      ipcRenderer.on(IPC.connectionChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.connectionChanged, handler)
      }
    }
  },
  profiles: {
    list: () => ipcRenderer.invoke(IPC.profileList),
    create: (draft) => ipcRenderer.invoke(IPC.profileCreate, draft),
    setActive: (id) => ipcRenderer.invoke(IPC.profileSetActive, id),
    update: (id, changes) => ipcRenderer.invoke(IPC.profileUpdate, { ...changes, id })
  },
  appearance: {
    set: (appearance) => ipcRenderer.invoke(IPC.appearanceSet, appearance)
  },
  logs: {
    info: () => ipcRenderer.invoke(IPC.logsInfo),
    clear: () => ipcRenderer.invoke(IPC.logsClear),
    openFolder: () => ipcRenderer.invoke(IPC.logsOpenFolder)
  },
  documents: {
    list: (profileId) => ipcRenderer.invoke(IPC.documentsList, profileId),
    create: (profileId, draft) => ipcRenderer.invoke(IPC.documentsCreate, { profileId, draft }),
    openOrCreateFromTopic: (profileId, draft) =>
      ipcRenderer.invoke(IPC.documentsOpenOrCreateFromTopic, { profileId, draft }),
    createFromOwnTopic: (profileId, draft) =>
      ipcRenderer.invoke(IPC.documentsCreateFromOwnTopic, { profileId, draft }),
    get: (profileId, documentId) => ipcRenderer.invoke(IPC.documentsGet, { profileId, documentId }),
    saveWorking: (profileId, documentId, working) =>
      ipcRenderer.invoke(IPC.documentsSaveWorking, { profileId, documentId, working })
  },
  feedback: {
    start: (request) => ipcRenderer.invoke(IPC.feedbackStart, request),
    cancel: (request) => ipcRenderer.invoke(IPC.feedbackCancel, request),
    state: (request) => ipcRenderer.invoke(IPC.feedbackState, request),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: RunState): void => listener(state)
      ipcRenderer.on(IPC.feedbackChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.feedbackChanged, handler)
      }
    }
  },
  improvement: {
    shadowJudge: (request) => ipcRenderer.invoke(IPC.improvementShadowJudge, request),
    cancelShadowJudge: (request) => ipcRenderer.invoke(IPC.improvementShadowJudgeCancel, request),
    shadowJudgeState: (runId) => ipcRenderer.invoke(IPC.improvementShadowJudgeState, { runId }),
    onShadowJudgeChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: ShadowJudgeState): void => listener(state)
      ipcRenderer.on(IPC.improvementShadowJudgeChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.improvementShadowJudgeChanged, handler)
      }
    }
  },
  discussion: {
    start: (request) => ipcRenderer.invoke(IPC.discussionStart, request),
    cancel: (request) => ipcRenderer.invoke(IPC.discussionCancel, request),
    state: (request) => ipcRenderer.invoke(IPC.discussionState, request),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: DiscussionState): void => listener(state)
      ipcRenderer.on(IPC.discussionChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.discussionChanged, handler)
      }
    }
  },
  journal: {
    seenCounts: (request) => ipcRenderer.invoke(IPC.journalSeenCounts, request),
    list: (request) => ipcRenderer.invoke(IPC.journalList, request),
    stats: (request) => ipcRenderer.invoke(IPC.journalStats, request),
    count: (request) => ipcRenderer.invoke(IPC.journalCount, request),
    levelImpressions: (request) => ipcRenderer.invoke(IPC.journalLevelImpressions, request),
    resolveSource: (request) => ipcRenderer.invoke(IPC.journalResolveSource, request),
    topCategories: (request) => ipcRenderer.invoke(IPC.journalTopCategories, request),
    exclude: (request) => ipcRenderer.invoke(IPC.journalExclude, request),
    unexclude: (request) => ipcRenderer.invoke(IPC.journalUnexclude, request),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, change: JournalChanged): void => listener(change)
      ipcRenderer.on(IPC.journalChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.journalChanged, handler)
      }
    },
    secondOpinion: {
      start: (request) => ipcRenderer.invoke(IPC.journalSecondOpinion, request),
      cancel: (request) => ipcRenderer.invoke(IPC.journalSecondOpinionCancel, request),
      state: (request) => ipcRenderer.invoke(IPC.journalSecondOpinionState, request),
      onChanged: (listener) => {
        const handler = (_event: IpcRendererEvent, state: SecondOpinionState): void =>
          listener(state)
        ipcRenderer.on(IPC.journalSecondOpinionChanged, handler)
        return () => {
          ipcRenderer.removeListener(IPC.journalSecondOpinionChanged, handler)
        }
      }
    }
  },
  drills: {
    preview: (request) => ipcRenderer.invoke(IPC.drillsPreview, request),
    start: (request) => ipcRenderer.invoke(IPC.drillsStart, request),
    cancel: (request) => ipcRenderer.invoke(IPC.drillsCancel, request),
    onGenerationChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: DrillGenerationState): void =>
        listener(state)
      ipcRenderer.on(IPC.drillsChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.drillsChanged, handler)
      }
    },
    generationState: (profileId) => ipcRenderer.invoke(IPC.drillsGenerationState, profileId),
    roundState: (request) => ipcRenderer.invoke(IPC.drillsRoundState, request),
    judgeState: (runId) => ipcRenderer.invoke(IPC.drillsJudgeState, runId),
    onJudgeChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: DrillJudgeState): void => listener(state)
      ipcRenderer.on(IPC.drillsJudgeChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.drillsJudgeChanged, handler)
      }
    },
    judge: (request) => ipcRenderer.invoke(IPC.drillsJudge, request),
    cancelJudge: (request) => ipcRenderer.invoke(IPC.drillsJudgeCancel, request),
    skip: (request) => ipcRenderer.invoke(IPC.drillsSkip, request),
    finish: (request) => ipcRenderer.invoke(IPC.drillsFinish, request),
    abandon: (request) => ipcRenderer.invoke(IPC.drillsAbandon, request),
    get: (request) => ipcRenderer.invoke(IPC.drillsGet, request),
    history: (request) => ipcRenderer.invoke(IPC.drillsHistory, request)
  },
  topics: {
    generate: (request) => ipcRenderer.invoke(IPC.topicsGenerate, request),
    cancel: (request) => ipcRenderer.invoke(IPC.topicsCancel, request),
    state: (request) => ipcRenderer.invoke(IPC.topicsState, request),
    surface: (request) => ipcRenderer.invoke(IPC.topicsSurface, request),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: TopicRunState): void => listener(state)
      ipcRenderer.on(IPC.topicsChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.topicsChanged, handler)
      }
    }
  },
  modelText: {
    start: (request) => ipcRenderer.invoke(IPC.modelTextStart, request),
    cancel: (request) => ipcRenderer.invoke(IPC.modelTextCancel, request),
    state: (request) => ipcRenderer.invoke(IPC.modelTextState, request),
    get: (request) => ipcRenderer.invoke(IPC.modelTextGet, request),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: ModelTextRunState): void => listener(state)
      ipcRenderer.on(IPC.modelTextChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.modelTextChanged, handler)
      }
    },
    attemptNote: (request) => ipcRenderer.invoke(IPC.modelTextAttemptNote, request),
    cancelAttemptNote: (request) => ipcRenderer.invoke(IPC.modelTextAttemptNoteCancel, request),
    attemptNoteState: (runId) => ipcRenderer.invoke(IPC.modelTextAttemptNoteState, { runId }),
    onAttemptNoteChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, state: ModelTextAttemptNoteState): void =>
        listener(state)
      ipcRenderer.on(IPC.modelTextAttemptNoteChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.modelTextAttemptNoteChanged, handler)
      }
    }
  }
}

contextBridge.exposeInMainWorld('sema', api)
