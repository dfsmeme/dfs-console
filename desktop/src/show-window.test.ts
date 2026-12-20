import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { allowShowWindow } from './show-window.ts'

it('只有这个窗口同源的主框架能叫出窗口', () => {
  let handler: (event: unknown) => void = () => {}
  const mainFrame = { origin: 'http://127.0.0.1:1' }
  const contents = { mainFrame, ipc: { handle: (_channel: string, run: typeof handler) => (handler = run) } }
  const show = vi.fn()
  let origin: string | null = 'http://127.0.0.1:1'
  allowShowWindow(contents as unknown as WebContents, () => origin, show)
  handler({ senderFrame: mainFrame })
  expect(show).toHaveBeenCalledTimes(1)
  for (const senderFrame of [null, { origin: 'http://127.0.0.1:1' }]) expect(() => handler({ senderFrame })).toThrow()
  origin = 'http://127.0.0.1:2'
  expect(() => handler({ senderFrame: mainFrame })).toThrow()
  expect(show).toHaveBeenCalledTimes(1)
})
