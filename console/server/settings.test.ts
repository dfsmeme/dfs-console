import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, SettingInfo } from '../shared/api.ts'
import { type Database, openDataDir } from './db.ts'
import { type Env, type SettingDefinition, SettingError, Settings } from './settings.ts'
import { tempDir } from './testing.ts'

let data: ReturnType<typeof tempDir>
let db: Database

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
})

afterEach(() => {
  db.close()
  data.remove()
})

const width: SettingDefinition = {
  key: 'plugins.editor.proxyWidth',
  section: 'plugin:editor',
  label: '代理的宽度',
  input: { type: 'number', min: 320, max: 3840, step: 10, unit: 'px' },
  defaultValue: 1280,
  env: { name: 'DFS_PROXY_WIDTH', parse: (raw) => Number(raw) },
}

const name: SettingDefinition = {
  key: 'console.name',
  section: 'general',
  label: '名字',
  input: { type: 'string', maxLength: 20 },
  defaultValue: '工作台',
  check: (value) => (String(value).startsWith('x') ? { ok: false, error: '不能以 x 开头' } : { ok: true, value }),
}

function make(env: Env = {}) {
  const events: ConsoleEvent[] = []
  const settings = new Settings({ db, env, publish: (event) => events.push(event), now: () => 1000 })
  settings.defineSection({ id: 'general', title: '基础', problem: null })
  settings.defineSection({ id: 'plugin:editor', title: '剪辑', problem: null })
  settings.define(name, width)
  const published = () => events.flatMap((event) => (event.type === 'settings' ? event.settings : [])) as SettingInfo[]
  return { settings, published }
}

function statusOf(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (error instanceof SettingError) return { status: error.status, message: error.message }
    throw error
  }
  return undefined
}

describe('取值', () => {
  it('没改过时是默认值', () => {
    const { settings } = make()
    expect(settings.get('plugins.editor.proxyWidth')).toBe(1280)
    expect(settings.info('plugins.editor.proxyWidth')).toMatchObject({
      value: 1280,
      source: 'default',
      env: 'DFS_PROXY_WIDTH',
    })
  })

  it('存下的值重启后还在', () => {
    make().settings.set('plugins.editor.proxyWidth', 1920)
    const reopened = new Settings({ db, env: {} })
    reopened.defineSection({ id: 'plugin:editor', title: '剪辑', problem: null })
    reopened.define(width)
    expect(reopened.info('plugins.editor.proxyWidth')).toMatchObject({ value: 1920, source: 'stored' })
  })

  it('环境变量优先于存下的值，去掉环境变量后存下的值重新生效', () => {
    make().settings.set('plugins.editor.proxyWidth', 1920)
    const { settings } = make({ DFS_PROXY_WIDTH: '640' })
    expect(settings.info('plugins.editor.proxyWidth')).toMatchObject({ value: 640, source: 'env' })
    expect(make({}).settings.get('plugins.editor.proxyWidth')).toBe(1920)
  })

  it('空的环境变量当作没给', () => {
    expect(make({ DFS_PROXY_WIDTH: '' }).settings.info('plugins.editor.proxyWidth').source).toBe('default')
  })

  it('库里存的值后来不合格了，当作没存', () => {
    db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)').run('plugins.editor.proxyWidth', '99')
    db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)').run('console.name', '{oops')
    const { settings } = make()
    expect(settings.info('plugins.editor.proxyWidth').source).toBe('default')
    expect(settings.info('console.name').source).toBe('default')
  })

  it('快照按登记的顺序列出分区和设置', () => {
    const snapshot = make().settings.snapshot()
    expect(snapshot.sections.map((section) => section.id)).toEqual(['general', 'plugin:editor'])
    expect(snapshot.settings.map((setting) => setting.key)).toEqual(['console.name', 'plugins.editor.proxyWidth'])
  })
})

describe('写入', () => {
  it('改了马上存，推一条事件', () => {
    const { settings, published } = make()
    const info = settings.set('plugins.editor.proxyWidth', 1920)
    expect(info).toMatchObject({ value: 1920, source: 'stored' })
    expect(published()).toEqual([info])
  })

  it('值不合格时回 400 和原因，不存', () => {
    const { settings, published } = make()
    expect(statusOf(() => settings.set('plugins.editor.proxyWidth', 100))).toEqual({
      status: 400,
      message: '数值需在 320px 到 3840px 之间',
    })
    expect(statusOf(() => settings.set('plugins.editor.proxyWidth', '1920'))?.status).toBe(400)
    expect(statusOf(() => settings.set('console.name', 'xyz'))).toEqual({ status: 400, message: '不能以 x 开头' })
    expect(settings.info('plugins.editor.proxyWidth').source).toBe('default')
    expect(settings.info('console.name').source).toBe('default')
    expect(published()).toEqual([])
  })

  it('自己的检查能换掉值，存的是换过的', () => {
    const settings = new Settings({ db, env: {} })
    settings.defineSection({ id: 'general', title: '基础', problem: null })
    settings.define({ ...name, check: (value) => ({ ok: true, value: String(value).toUpperCase() }) })
    expect(settings.set('console.name', ' abc ').value).toBe('ABC')
  })

  it('环境变量指定的项不能改、不能恢复默认', () => {
    const { settings } = make({ DFS_PROXY_WIDTH: '640' })
    const expected = { status: 409, message: '由环境变量 DFS_PROXY_WIDTH 指定，无法在此修改' }
    expect(statusOf(() => settings.set('plugins.editor.proxyWidth', 1920))).toEqual(expected)
    expect(statusOf(() => settings.reset('plugins.editor.proxyWidth'))).toEqual(expected)
  })

  it('恢复默认删掉存下的值', () => {
    const { settings, published } = make()
    settings.set('console.name', '我的工作台')
    const info = settings.reset('console.name')
    expect(info).toMatchObject({ value: '工作台', source: 'default' })
    expect(db.prepare('SELECT COUNT(*) AS n FROM settings').get()).toEqual({ n: 0 })
    expect(published().map((setting) => setting.value)).toEqual(['我的工作台', '工作台'])
  })

  it('没有这项设置时回 404', () => {
    const { settings } = make()
    expect(statusOf(() => settings.set('console.nope', 1))?.status).toBe(404)
    expect(statusOf(() => settings.reset('console.nope'))?.status).toBe(404)
  })
})

describe('生效', () => {
  it('值变了才调生效函数', () => {
    const { settings } = make()
    const seen: unknown[] = []
    settings.onChange('plugins.editor.proxyWidth', (value) => seen.push(value))
    settings.set('plugins.editor.proxyWidth', 1920)
    settings.set('plugins.editor.proxyWidth', 1920)
    settings.reset('plugins.editor.proxyWidth')
    settings.reset('plugins.editor.proxyWidth')
    expect(seen).toEqual([1920, 1280])
  })

  it('生效函数出错不影响保存', () => {
    const { settings } = make()
    settings.onChange('console.name', () => {
      throw new Error('坏了')
    })
    const errors = console.error
    console.error = () => {}
    try {
      expect(settings.set('console.name', '新名字').value).toBe('新名字')
    } finally {
      console.error = errors
    }
    expect(settings.get('console.name')).toBe('新名字')
  })

  it('说明变了时再推一次', () => {
    let note = '甲'
    const events: ConsoleEvent[] = []
    const settings = new Settings({ db, env: {}, publish: (event) => events.push(event) })
    settings.defineSection({ id: 'general', title: '基础', problem: null })
    settings.define({ ...name, note: () => ({ tone: 'info', text: note, link: null }) })
    expect(settings.info('console.name').note?.text).toBe('甲')
    note = '乙'
    settings.refresh('console.name')
    expect(events).toEqual([
      { type: 'settings', settings: [expect.objectContaining({ note: { tone: 'info', text: '乙', link: null } })] },
    ])
  })
})

describe('声明', () => {
  it('键、分区、默认值都要合格，不能重复', () => {
    const settings = new Settings({ db, env: {} })
    settings.defineSection({ id: 'general', title: '基础', problem: null })
    expect(() => settings.defineSection({ id: 'general', title: '基础', problem: null })).toThrow('Duplicate section')
    expect(() => settings.define({ ...name, key: 'Name' })).toThrow('Invalid setting key')
    expect(() => settings.define({ ...name, section: 'nope' })).toThrow('unregistered section')
    expect(() => settings.define({ ...name, defaultValue: 3 })).toThrow('Invalid default')
    settings.define(name)
    expect(() => settings.define(name)).toThrow('Duplicate setting')
  })
})

describe('重启后生效', () => {
  it('说明里带上还在用旧值的个数，重启交给这一项自己的做法', () => {
    let pending = 2
    const runs: number[] = []
    const settings = new Settings({ db, env: {} })
    settings.defineSection({ id: 'plugin:editor', title: '剪辑', problem: null })
    settings.define(
      {
        ...width,
        applies: 'restart',
        restart: {
          pending: () => pending,
          run: () => {
            runs.push(pending)
            pending = 0
            return 2
          },
        },
      },
      { ...width, key: 'plugins.editor.other' },
    )
    expect(settings.info('plugins.editor.proxyWidth')).toMatchObject({ applies: 'restart', pendingRestarts: 2 })
    expect(settings.restart('plugins.editor.proxyWidth')).toBe(2)
    expect(runs).toEqual([2])
    expect(settings.info('plugins.editor.proxyWidth').pendingRestarts).toBe(0)
    expect(settings.info('plugins.editor.other').pendingRestarts).toBe(0)
    expect(statusOf(() => settings.restart('plugins.editor.other'))).toEqual({
      status: 404,
      message: '这项设置无需重启',
    })
  })
})
