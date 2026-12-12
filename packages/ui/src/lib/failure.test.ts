import { describe, expect, it } from 'vitest'
import { errorFailure, failureOf, replyMessage, UNREACHABLE, withNext } from './failure'
import { setPluginPage } from './plugin-page'

setPluginPage('board', { zh: { title: '表格', noun: '表格' }, en: { title: 'Board', noun: 'board' } })

describe('failureOf', () => {
  it('puts an untranslated error behind the fallback reason', () => {
    expect(failureOf('Failed to fetch', UNREACHABLE())).toEqual({ reason: UNREACHABLE(), detail: 'Failed to fetch' })
    expect(errorFailure(new TypeError('Failed to fetch'), UNREACHABLE())).toEqual({
      reason: UNREACHABLE(),
      detail: 'Failed to fetch',
    })
  })

  it('keeps a Chinese reason and splits off the raw part after the colon', () => {
    expect(failureOf('连不上素材库：fetch failed', UNREACHABLE())).toEqual({
      reason: '连不上素材库',
      detail: 'fetch failed',
    })
    expect(failureOf('不是合法的 JSON：Unexpected token } in JSON at position 3', UNREACHABLE())).toEqual({
      reason: '不是合法的 JSON',
      detail: 'Unexpected token } in JSON at position 3',
    })
  })

  it('leaves a Chinese explanation whole', () => {
    expect(failureOf('分镜刚被改过：场 B 是第 3 版', UNREACHABLE())).toEqual({
      reason: '分镜刚被改过：场 B 是第 3 版',
      detail: null,
    })
    expect(failureOf('lines.py 退出码 1', UNREACHABLE())).toEqual({ reason: 'lines.py 退出码 1', detail: null })
  })

  it('uses the fallback for an empty message', () => {
    expect(failureOf('  ', UNREACHABLE())).toEqual({ reason: UNREACHABLE(), detail: null })
    expect(errorFailure(null, UNREACHABLE())).toEqual({ reason: UNREACHABLE(), detail: null })
  })
})

describe('withNext', () => {
  it('joins the next step with a semicolon and drops a trailing full stop', () => {
    expect(withNext('无法连接分镜插件', '请稍后重试')).toBe('无法连接分镜插件；请稍后重试')
    expect(withNext('素材库返回的格式有误。', '请稍后重试')).toBe('素材库返回的格式有误；请稍后重试')
    expect(withNext('无法连接分镜插件，', '请稍后重试')).toBe('无法连接分镜插件，请稍后重试')
  })
})

describe('replyMessage', () => {
  it('takes the error out of a JSON reply', () => {
    expect(replyMessage(400, '{"error":"要给 ops"}')).toBe('要给 ops')
  })

  it('names the status and keeps an untranslated body as the raw part', () => {
    expect(replyMessage(500, 'Internal Server Error')).toBe('表格插件返回 500：Internal Server Error')
    expect(failureOf(replyMessage(500, 'Internal Server Error'), UNREACHABLE())).toEqual({
      reason: '表格插件返回 500',
      detail: 'Internal Server Error',
    })
  })

  it('falls back to the status when the body is empty', () => {
    expect(replyMessage(502, '')).toBe('表格插件返回 502')
  })

  it('names the plugin that set up the page', () => {
    expect(UNREACHABLE()).toBe('无法连接表格插件，可能正在重启')
  })
})
