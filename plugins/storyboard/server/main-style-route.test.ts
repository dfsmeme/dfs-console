import { type MainStyleResult, type MainStyleState, STORYBOARD_MAIN_STYLE_PATH } from '@dfs/contracts'
import { cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { FakeHost, HUB, owner, STYLE_A, STYLE_B, STYLE_C, setup } from './testing.ts'

const MAIN_STYLE = `/${STORYBOARD_MAIN_STYLE_PATH}`

afterEach(cleanTempDirs)

function world() {
  const host = new FakeHost()
    .addStyle(STYLE_A, '杂志', '深底')
    .addStyle(STYLE_B, '白纸', '白底')
    .addStyle(STYLE_C, '品牌', '红标', true)
  return setup({ host })
}

type World = ReturnType<typeof world>

async function read(s: World) {
  return (await (await s.app.request(MAIN_STYLE)).json()) as MainStyleState
}

async function set(s: World, body: object) {
  const res = await s.app.request(MAIN_STYLE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await res.json()) as MainStyleResult
}

describe('风格库设项目风格（0178）', () => {
  it('读出主风格、自由度、挂着的品牌风格和分镜条数', async () => {
    const s = world()
    owner(s, [HUB])
    owner(s, [
      {
        op: 'update_board',
        version: (await read(s)).version,
        style: { main: STYLE_A, styleIds: [STYLE_C], notes: '' },
      },
    ])
    expect(await read(s)).toMatchObject({
      main: STYLE_A,
      noMain: false,
      freedom: 'balanced',
      brandIds: [STYLE_C],
      inheritedFrom: null,
      panels: s.service.board.panels.length,
      readOnly: null,
    })
  })

  it('换主风格和自由度走分镜表的写入，能在分镜表里撤销', async () => {
    const s = world()
    owner(s, [
      {
        op: 'update_board',
        version: (await read(s)).version,
        style: { main: STYLE_A, styleIds: [STYLE_C], notes: '留白' },
      },
    ])
    const { version } = await read(s)
    const result = await set(s, { main: STYLE_B, freedom: 'strict', version })
    expect(result).toMatchObject({ ok: true, state: { main: STYLE_B, freedom: 'strict', brandIds: [STYLE_C] } })
    expect(s.service.board.style).toMatchObject({
      main: STYLE_B,
      freedom: 'strict',
      styleIds: [STYLE_C],
      notes: '留白',
    })
    expect(s.service.state('').owner.undo).toMatchObject({ label: '更换主风格（整份）' })
    expect(s.service.undo('').ok).toBe(true)
    expect(s.service.board.style).toMatchObject({ main: STYLE_A })
  })

  it('自由度没变时不写进去', async () => {
    const s = world()
    const { version } = await read(s)
    await set(s, { main: STYLE_A, freedom: 'balanced', version })
    expect(s.service.board.style.freedom).toBeUndefined()
  })

  it('版本对不上时不盖掉，回现在的主风格', async () => {
    const s = world()
    const { version } = await read(s)
    owner(s, [{ op: 'update_board', version, style: { main: STYLE_A, styleIds: [], notes: '' } }])
    const result = await set(s, { main: STYLE_B, freedom: 'balanced', version })
    expect(result).toMatchObject({ ok: false, conflict: true, state: { main: STYLE_A } })
    expect(s.service.board.style.main).toBe(STYLE_A)
  })

  it('品牌风格、已删除的不能当主风格', async () => {
    const s = world()
    const gone = s.host.styles.get(STYLE_B)
    if (gone) gone.deleted = true
    const brand = await set(s, { main: STYLE_C, freedom: 'balanced', version: (await read(s)).version })
    expect(brand).toMatchObject({ ok: false, conflict: false, error: '品牌风格不能设为主风格' })
    const deleted = await set(s, { main: STYLE_B, freedom: 'balanced', version: (await read(s)).version })
    expect(deleted).toMatchObject({ ok: false, conflict: false, error: '这条风格已删除' })
    expect(s.service.board.style.main).toBeNull()
  })

  it('请求不对回 400', async () => {
    const s = world()
    const res = await s.app.request(MAIN_STYLE, { method: 'POST', body: '{}' })
    expect(res.status).toBe(400)
  })
})
