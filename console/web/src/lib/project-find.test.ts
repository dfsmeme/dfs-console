import { describe, expect, it } from 'vitest'
import type { ProjectSummary, ThreadSummary } from '../../../shared/api'
import { findable, matching } from './project-find'

const project = (id: string, over: Partial<ProjectSummary> = {}) =>
  ({ id, name: `dir-${id}`, title: `Title ${id}`, dir: `/tmp/${id}`, ...over }) as ProjectSummary
const thread = (id: string, projectId: string, over: Partial<ThreadSummary> = {}) =>
  ({
    id,
    projectId,
    title: `Chat ${id}`,
    state: 'idle',
    pinned: false,
    archived: false,
    parentId: null,
    lastTurn: null,
    actedAt: 1,
    ...over,
  }) as ThreadSummary

const find = (query: string) =>
  matching(
    findable({
      projects: [project('a'), project('b', { problem: 'missing' })],
      drafts: [{ projectId: 'a', title: 'Draft hook' }],
      threads: [
        thread('one', 'a', { state: 'waiting', pinned: true }),
        thread('two', 'b', { archived: true }),
        thread('lost', 'removed'),
      ],
      now: 10,
    }),
    query,
  )

describe('project find', () => {
  it('lists projects first and leaves out unavailable projects and chats of removed projects', () => {
    expect(find('').map((result) => [result.kind, result.title])).toEqual([
      ['project', 'Title a'],
      ['draft', 'Draft hook'],
      ['thread', 'Chat one'],
      ['thread', 'Chat two'],
    ])
  })

  it('matches chats by title, project title and folder name', () => {
    expect(find(' DRAFT ').map((result) => result.title)).toEqual(['Draft hook'])
    expect(find('dir-b').map((result) => result.title)).toEqual(['Chat two'])
    expect(find('nothing')).toEqual([])
  })

  it('keeps the most urgent status and the archived mark', () => {
    expect(find('chat')).toMatchObject([
      { status: 'waiting', archived: false },
      { status: null, archived: true },
    ])
  })
})
