import { PLUGIN_REMOTE_RENDERS_ENV, PROJECT_DELETE_ONLY_ENV } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { launch } from './launch.ts'

afterEach(() => {
  delete process.env[PROJECT_DELETE_ONLY_ENV]
  delete process.env[PLUGIN_REMOTE_RENDERS_ENV]
})

describe('启动', () => {
  it('平常跑主服务，工作台要删项目时只跑删除服务', async () => {
    const ran: string[] = []
    const main = async () => ran.push('main')
    const deleteOnly = async () => ran.push('delete-only')
    await launch(main, deleteOnly)
    process.env[PROJECT_DELETE_ONLY_ENV] = '1'
    await launch(main, deleteOnly)
    expect(ran).toEqual(['main', 'delete-only'])
  })

  it('给远程项目出片时只跑出片入口；插件没有这个入口就照常跑主服务', async () => {
    const ran: string[] = []
    const main = async () => ran.push('main')
    const deleteOnly = async () => ran.push('delete-only')
    const remote = async () => ran.push('remote-renders')
    process.env[PLUGIN_REMOTE_RENDERS_ENV] = '剪辑电脑'
    await launch(main, deleteOnly, remote)
    await launch(main, deleteOnly)
    expect(ran).toEqual(['remote-renders', 'main'])
  })
})
