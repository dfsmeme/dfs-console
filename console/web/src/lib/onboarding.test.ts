import { describe, expect, it } from 'vitest'
import type { OnboardingItem } from '../../../shared/api'
import { missingRequired, onboardingSummary } from './onboarding'

function item(id: OnboardingItem['id'], ok: boolean, optional = false): OnboardingItem {
  return { id, name: id, ok, optional, found: null, purpose: '', missing: '', links: [] }
}

describe('上手检查的说法', () => {
  it('只数必需的', () => {
    const items = [item('git', false), item('node', true), item('tailscale', false, true)]
    expect(missingRequired(items).map((entry) => entry.id)).toEqual(['git'])
    expect(onboardingSummary(items)).toBe('还缺 1 项：git')
  })

  it('必需的都有了', () => {
    expect(onboardingSummary([item('git', true), item('tailscale', false, true)])).toBe('必需的都装好了，可以开始用')
  })
})
