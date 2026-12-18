import { expect, it } from 'vitest'
import { prepareDevelopmentStop } from './dev-instance.ts'
import { IdleCheck } from './idle.ts'
import { MaintenanceLock } from './server-update/maintenance.ts'

function host(busy: string) {
  const idle = new IdleCheck({
    conversations: () => ({ running: busy === 'turn' ? 1 : 0, waiting: 0, queued: 0 }),
    plugins: async () => ({ kinds: busy === 'upload' ? ['upload'] : [], unanswered: busy === 'plugin' ? 1 : 0 }),
    renders: async () => busy === 'render',
    unsaved: async () => busy === 'unsaved',
  })
  const maintenance = new MaintenanceLock({ writing: () => idle.writing, publish: () => {} })
  return { maintenance, idle }
}

it.each(['render', 'turn', 'upload', 'plugin', 'unsaved'])('联调切换遇到 %s 会顺延并继续接受写入', async (reason) => {
  const input = host(reason)
  await expect(prepareDevelopmentStop(input)).rejects.toThrow(reason)
  expect(input.maintenance.locked).toBe(false)
})

it('允许在刚完成写入的联调实例上切换，保持维护锁直到退出', async () => {
  const input = host('')
  const end = input.idle.beginWrite()
  const draining = prepareDevelopmentStop(input)
  end()
  await draining
  expect(input.maintenance.view?.reason).toBe('stop')
})
