import { z } from 'zod'
import { RunFailureSchema } from './run'

/**
 * Per-issue follow-up conversations (docs/design/feedback-studio.md).
 *
 * A thread belongs to one immutable reviewed version and one issue id. It is
 * stored on that version's optional `discussions` map, so navigating away,
 * restarting, or re-reviewing unchanged text never loses it. The renderer only
 * ever sees role + text + timestamps; prompts, keys, and raw provider text stay
 * in main.
 */
/** A learner's question is capped here; an assistant answer may be longer. */
export const DISCUSSION_MESSAGE_MAX = 2000
export const DISCUSSION_ANSWER_MAX = 4000
export const DISCUSSION_TEXT_MAX = 4000
export const DISCUSSION_THREAD_MAX = 100

export const DiscussionMessageRoleSchema = z.enum(['user', 'assistant'])
export type DiscussionMessageRole = z.infer<typeof DiscussionMessageRoleSchema>

export const DiscussionMessageSchema = z
  .object({
    id: z.string().min(1),
    role: DiscussionMessageRoleSchema,
    text: z.string().trim().min(1).max(DISCUSSION_TEXT_MAX),
    createdAt: z.iso.datetime()
  })
  .strict()
export type DiscussionMessage = z.infer<typeof DiscussionMessageSchema>

export const DiscussionThreadSchema = z
  .object({
    messages: z.array(DiscussionMessageSchema).max(DISCUSSION_THREAD_MAX)
  })
  .strict()
export type DiscussionThread = z.infer<typeof DiscussionThreadSchema>

/** Issue id → thread. Optional on a version, so older documents stay readable. */
export const IssueDiscussionsSchema = z.record(z.string().min(1), DiscussionThreadSchema)
export type IssueDiscussions = z.infer<typeof IssueDiscussionsSchema>

/** The model's only output: an explanatory answer in the profile's L1. */
export const DiscussionOutputSchema = z
  .object({
    answerL1: z.string().trim().min(1).max(DISCUSSION_ANSWER_MAX)
  })
  .strict()
export type DiscussionOutput = z.infer<typeof DiscussionOutputSchema>

export const DISCUSSION_STATUSES = ['running', 'settled', 'cancelled', 'failed'] as const
export type DiscussionStatus = (typeof DISCUSSION_STATUSES)[number]

/**
 * The renderer-safe run envelope. The question is already persisted on the
 * version before the request leaves main; no prompt, key, or provider text is
 * representable here.
 */
export const DiscussionStateSchema = z
  .object({
    runId: z.string().min(1),
    profileId: z.string().min(1),
    documentId: z.string().min(1),
    documentVersionId: z.string().min(1),
    issueId: z.string().min(1),
    status: z.enum(DISCUSSION_STATUSES),
    elapsedMs: z.number().int().nonnegative(),
    /** True once the run passed the shared slow threshold. */
    slow: z.boolean(),
    failure: RunFailureSchema.nullable()
  })
  .strict()
export type DiscussionState = z.infer<typeof DiscussionStateSchema>

/** One thread's persisted messages, or an empty list for a new conversation. */
export function discussionMessages(
  discussions: IssueDiscussions | undefined,
  issueId: string
): DiscussionMessage[] {
  return discussions?.[issueId]?.messages ?? []
}

/**
 * A failed or cancelled run can retry only the latest user question. Once an
 * assistant answer follows it, a retry has nothing to answer.
 */
export function canRetryDiscussion(messages: readonly DiscussionMessage[]): boolean {
  return messages.at(-1)?.role === 'user'
}

/** Keeps only threads whose issue id still exists after an unchanged re-review. */
export function carryDiscussions(
  discussions: IssueDiscussions | undefined,
  issueIds: readonly string[]
): IssueDiscussions | undefined {
  if (!discussions) return undefined
  const keep = new Set(issueIds)
  const carried: IssueDiscussions = {}
  for (const [issueId, thread] of Object.entries(discussions)) {
    if (keep.has(issueId)) carried[issueId] = thread
  }
  return Object.keys(carried).length > 0 ? carried : undefined
}
