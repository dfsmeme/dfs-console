import { expect, it, vi } from 'vitest'
import { QuitFlow } from './quit.ts'

function event() {
  const state = { defaultPrevented: false }
  return Object.assign(state, {
    preventDefault: () => {
      state.defaultPrevented = true
    },
  })
}

function setup({ running = true, answers = [true] } = {}) {
  let finish = () => {}
  const options = {
    confirm: vi.fn(() => answers.shift() ?? true),
    accept: vi.fn(),
    running: vi.fn(() => running),
    stop: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    ),
    exit: vi.fn(),
  }
  const flow = new QuitFlow(options)
  let windowOpen = true
  const quit = () => {
    const before = event()
    flow.beforeQuit(before)
    if (before.defaultPrevented) return
    if (windowOpen && !flow.accepted) return
    windowOpen = false
    flow.willQuit(event())
  }
  return { options, flow, quit, finish: () => finish(), windowOpen: () => windowOpen }
}

it('keeps running when the upload confirmation says stay', () => {
  const { options, flow, quit, windowOpen } = setup({ answers: [false] })
  quit()
  expect(options.confirm).toHaveBeenCalledTimes(1)
  expect(options.accept).not.toHaveBeenCalled()
  expect(flow.accepted).toBe(false)
  expect(windowOpen()).toBe(true)
  expect(options.stop).not.toHaveBeenCalled()
})

it('asks again after staying and quits once confirmed', async () => {
  const { options, flow, quit, finish, windowOpen } = setup({ answers: [false, true] })
  quit()
  quit()
  expect(options.confirm).toHaveBeenCalledTimes(2)
  expect(options.accept).toHaveBeenCalledTimes(1)
  expect(flow.accepted).toBe(true)
  expect(windowOpen()).toBe(false)
  expect(options.stop).toHaveBeenCalledTimes(1)
  finish()
  await vi.waitFor(() => expect(options.exit).toHaveBeenCalledTimes(1))
})

it('waits for the sync to stop and exits once however many quits arrive', async () => {
  const { options, quit, flow, finish } = setup()
  quit()
  const late = event()
  flow.beforeQuit(event())
  flow.willQuit(late)
  expect(late.defaultPrevented).toBe(true)
  expect(options.confirm).toHaveBeenCalledTimes(1)
  expect(options.accept).toHaveBeenCalledTimes(1)
  expect(options.stop).toHaveBeenCalledTimes(1)
  expect(options.exit).not.toHaveBeenCalled()
  finish()
  await vi.waitFor(() => expect(options.exit).toHaveBeenCalledTimes(1))
  flow.willQuit(event())
  await Promise.resolve()
  expect(options.exit).toHaveBeenCalledTimes(1)
})

it('leaves an idle client to the normal quit', () => {
  const { options, flow } = setup({ running: false })
  flow.beforeQuit(event())
  const willQuit = event()
  flow.willQuit(willQuit)
  expect(options.accept).toHaveBeenCalledTimes(1)
  expect(willQuit.defaultPrevented).toBe(false)
  expect(options.stop).not.toHaveBeenCalled()
  expect(options.exit).not.toHaveBeenCalled()
})
