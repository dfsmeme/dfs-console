import { describe, expect, it } from 'vitest'
import { isRemoteRequest, isUnder, normalizeBase, splitUrl, stripBase } from './routing.ts'

describe('路径前缀', () => {
  it('base 是 / 时原样返回', () => {
    expect(stripBase('/api/project', '/')).toBe('/api/project')
  })

  it('去掉工作台挂载的前缀', () => {
    const base = '/projects/p1/plugins/editor/'
    expect(stripBase('/projects/p1/plugins/editor/api/project', base)).toBe('/api/project')
    expect(stripBase('/projects/p1/plugins/editor/static/a.mp4?orig', base)).toBe('/static/a.mp4?orig')
    expect(stripBase('/projects/p1/plugins/editor', base)).toBe('/')
    expect(stripBase('/projects/p1/plugins/editor?c=Main', base)).toBe('/?c=Main')
  })

  it('前缀不符时返回 null', () => {
    expect(stripBase('/api/project', '/projects/p1/plugins/editor/')).toBeNull()
    expect(stripBase('/projects/p1/plugins/editorx/api', '/projects/p1/plugins/editor/')).toBeNull()
  })

  it('isUnder 按整段匹配', () => {
    expect(isUnder('/static/a.mp4', 'static')).toBe(true)
    expect(isUnder('/static', 'static')).toBe(true)
    expect(isUnder('/static?x', 'static')).toBe(true)
    expect(isUnder('/static-orig/a.mp4', 'static')).toBe(false)
    expect(isUnder('/static-orig/a.mp4', 'static-orig')).toBe(true)
    expect(isUnder('/apis', 'api')).toBe(false)
  })

  it('splitUrl 不解码、不规范化路径', () => {
    expect(splitUrl('/static/../x?orig')).toEqual({ pathname: '/static/../x', query: 'orig' })
    expect(splitUrl('/static/a.mp4')).toEqual({ pathname: '/static/a.mp4', query: '' })
  })
})

describe('--base', () => {
  it('不给或给 / 时挂在根上', () => {
    expect(normalizeBase(undefined)).toBe('/')
    expect(normalizeBase('')).toBe('/')
    expect(normalizeBase('/')).toBe('/')
  })

  it('工作台给的前缀原样用，补上结尾的斜杠', () => {
    const base = '/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/editor/'
    expect(normalizeBase(base)).toBe(base)
    expect(normalizeBase(base.slice(0, -1))).toBe(base)
    expect(normalizeBase('/a//b/')).toBe('/a/b/')
  })

  it.each([
    ['相对路径', 'projects/p/plugins/editor/'],
    ['协议相对地址', '//evil.example/'],
    ['完整地址', 'http://127.0.0.1/'],
    ['带 ..', '/projects/../x/'],
    ['带 .', '/projects/./x/'],
    ['带查询', '/projects/p/?x=1'],
    ['带 #', '/projects/p#x'],
    ['带反斜杠', '/projects\\p/'],
    ['带空白', '/projects/p q/'],
    ['带百分号编码', '/projects/%2e%2e/'],
  ])('拒绝%s', (_, raw) => {
    expect(normalizeBase(raw)).toBeNull()
  })

  it('去掉前缀后 /api、/static 和 Vite 的模块都能分开', () => {
    const base = normalizeBase('/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/editor') ?? ''
    const inner = (url: string) => stripBase(url, base)
    expect(inner(`${base}api/health`)).toBe('/api/health')
    expect(isUnder(inner(`${base}api/health`) ?? '', 'api')).toBe(true)
    expect(isUnder(inner(`${base}static/clips/a.mp4?orig`) ?? '', 'static')).toBe(true)
    expect(isUnder(inner(`${base}static-orig/clips/a.mp4`) ?? '', 'static-orig')).toBe(true)
    expect(inner(`${base}@fs/tmp/root/003/remotion/src/index.ts`)).toBe('/@fs/tmp/root/003/remotion/src/index.ts')
    expect(inner('/projects/prj_01ARYZ6S41TSV4RRFFQ69G5FAV/plugins/other/api/health')).toBeNull()
  })
})

describe('从别的机器来的请求', () => {
  it('看工作台转发时带的 X-Forwarded-Host：不是本机就是别的机器', () => {
    expect(isRemoteRequest({ 'x-forwarded-host': 'box.tailnet.ts.net' })).toBe(true)
    expect(isRemoteRequest({ 'x-forwarded-host': '100.64.0.7:9010' })).toBe(true)
    expect(isRemoteRequest({ 'x-forwarded-host': ['box.tailnet.ts.net', '127.0.0.1'] })).toBe(true)
  })

  it('127.0.0.1、localhost、::1（带不带端口）和没有这个头的都是本机', () => {
    for (const host of ['127.0.0.1:9010', '127.0.0.1', 'localhost:9010', 'LOCALHOST', '[::1]:9010', '::1']) {
      expect(isRemoteRequest({ 'x-forwarded-host': host })).toBe(false)
    }
    expect(isRemoteRequest({})).toBe(false)
    expect(isRemoteRequest({ 'x-forwarded-host': '' })).toBe(false)
    expect(isRemoteRequest({ host: 'box.tailnet.ts.net' })).toBe(false)
  })

  it('多个值时只看第一个', () => {
    expect(isRemoteRequest({ 'x-forwarded-host': 'box.tailnet.ts.net, 127.0.0.1' })).toBe(true)
    expect(isRemoteRequest({ 'x-forwarded-host': '127.0.0.1:9010, box.tailnet.ts.net' })).toBe(false)
  })
})
