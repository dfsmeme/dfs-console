import { describe, expect, it } from 'vitest'
import { audienceMeta, toolAudienceOf, toolListedFor } from './tool-audience.ts'

describe('tool audience', () => {
  it('reads the audience from _meta', () => {
    expect(toolAudienceOf({ name: 'a', _meta: audienceMeta('climb') })).toBe('climb')
    expect(toolAudienceOf({ name: 'a' })).toBeNull()
    expect(toolAudienceOf({ name: 'a', _meta: { other: 1 } })).toBeNull()
  })

  it('lists untagged tools everywhere and tagged ones only for their audience', () => {
    const none = new Set<string>()
    expect(toolListedFor({ name: 'a' }, none)).toBe(true)
    expect(toolListedFor({ name: 'a', _meta: audienceMeta('climb') }, none)).toBe(false)
    expect(toolListedFor({ name: 'a', _meta: audienceMeta('climb') }, new Set(['climb']))).toBe(true)
    expect(toolListedFor({ name: 'a', _meta: audienceMeta('curation') }, new Set(['climb']))).toBe(false)
  })

  it('hides tools with a malformed audience', () => {
    expect(toolListedFor({ name: 'a', _meta: { 'dfs/audience': 3 } }, new Set(['climb']))).toBe(false)
    expect(toolListedFor({ name: 'a', _meta: { 'dfs/audience': 'Bad Name' } }, new Set(['Bad Name']))).toBe(false)
  })
})
