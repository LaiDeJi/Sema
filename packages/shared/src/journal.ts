import { z } from 'zod'
import { IssueSchema } from './feedback'

/**
 * Journal records are append-only events (one JSON line per event in
 * profiles/<id>/journal/events.jsonl). SQLite is only a rebuildable index.
 */
export const JournalEventSchema = z.object({
  v: z.literal(1),
  id: z.string(),
  profileId: z.string(),
  documentId: z.string(),
  filedAt: z.iso.datetime(),
  source: z.literal('feedback'),
  issue: IssueSchema
})
export type JournalEvent = z.infer<typeof JournalEventSchema>
