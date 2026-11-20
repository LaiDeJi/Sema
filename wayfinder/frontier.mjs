#!/usr/bin/env node
// Print the frontier: open, unclaimed tickets whose blocked_by ids are all closed.
// Frontmatter uses simple `key: value` lines on purpose; keep it that way.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), 'tickets')

const tickets = readdirSync(dir)
  .filter((file) => file.endsWith('.md'))
  .map((file) => {
    const frontmatter = readFileSync(join(dir, file), 'utf8').split(/^---$/m)[1] ?? ''
    const field = (name) => frontmatter.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'))?.[1] ?? ''
    return {
      file,
      id: field('id').replace(/['"]/g, ''),
      title: field('title'),
      status: field('status'),
      claimedBy: field('claimed_by').replace(/['"]/g, ''),
      blockedBy: field('blocked_by').match(/\d+/g) ?? []
    }
  })

const closed = new Set(
  tickets.filter((ticket) => ticket.status === 'closed').map((ticket) => ticket.id)
)
const frontier = tickets
  .filter(
    (ticket) =>
      ticket.status === 'open' &&
      !ticket.claimedBy &&
      ticket.blockedBy.every((id) => closed.has(id))
  )
  .sort((a, b) => a.id.localeCompare(b.id))

if (frontier.length === 0) console.log('Frontier is empty.')
for (const ticket of frontier)
  console.log(`${ticket.id}  ${ticket.title}  (tickets/${ticket.file})`)
