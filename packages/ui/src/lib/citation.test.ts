import { expect, it, vi } from 'vitest'
import { citationReceiver } from './citation'

it('只接本次登记的新引用，重复和乱序通知不重放', () => {
  const invoke = vi.fn()
  const receive = citationReceiver('live', invoke)
  for (const sequence of [2, 2, 1, 3]) receive({ registration: 'live', sequence })
  receive({ registration: 'old', sequence: 4 })
  expect(invoke.mock.calls.map(([cite]) => cite)).toEqual(
    [2, 3].map((sequence) => ({ registration: 'live', sequence })),
  )
})
