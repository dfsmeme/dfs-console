import { PROJECT_DELETE_ONLY_ENV } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { launch } from './launch.ts'

afterEach(() => {
  delete process.env[PROJECT_DELETE_ONLY_ENV]
})

describe('启动', () => {
  it('平常跑主服务，工作台要删工程时只跑删除服务', async () => {
    const ran: string[] = []
    const main = async () => ran.push('main')
    const deleteOnly = async () => ran.push('delete-only')
    await launch(main, deleteOnly)
    process.env[PROJECT_DELETE_ONLY_ENV] = '1'
    await launch(main, deleteOnly)
    expect(ran).toEqual(['main', 'delete-only'])
  })
})
