import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HOST_GENERATE_PATH, HostGenerated, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startHttpServer } from '../testing.ts'
import { type GenerateRequest, PluginGenerator } from './generate.ts'
import type { PluginCaller } from './host.ts'
import { handleHostApi } from './host-api.ts'

const input = { prompt: '挑出值得做的', schema: { type: 'object' }, attended: true }
const undo: (() => void)[] = []
afterEach(() => {
  for (const step of undo.splice(0)) step()
})

function generator(
  vendor: 'codex' | 'agy' | null,
  reply: (request: GenerateRequest) => Promise<string>,
  { apiKey = false, local = false } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-generate-test-'))
  undo.push(() => rmSync(dir, { recursive: true, force: true }))
  const codex = vi.fn(reply)
  const agy = vi.fn(reply)
  const usesLocalCodex = vi.fn(async () => local)
  const choose = vi.fn(async () => (vendor ? ({ vendor, model: 'm', effort: null } as never) : null))
  const made = new PluginGenerator({
    usesLocalCodex,
    usesApiKey: () => apiKey,
    choose,
    codex,
    agy,
    workDir: join(dir, 'work'),
  })
  return { made, codex, agy, usesLocalCodex, choose }
}

describe('插件请助手一次写好', () => {
  it('Codex 按格式答，agy 把格式写进话里', async () => {
    const first = generator('codex', async () => '{"a":1}')
    expect(await first.made.generate('topics', input)).toEqual({ ok: true, value: { a: 1 }, model: 'm' })
    expect(first.codex.mock.calls[0]?.[0]).toMatchObject({ prompt: input.prompt, schema: input.schema })
    const second = generator('agy', async () => '```json\n{"a":2}\n```')
    expect(await second.made.generate('topics', input)).toMatchObject({ ok: true, value: { a: 2 } })
    expect(second.agy.mock.calls[0]?.[0].prompt).toContain('{"type":"object"}')
  })

  it('没有能用的助手、答得不对、中途出错都说明原因，之后还能再用', async () => {
    expect(await generator(null, async () => '').made.generate('topics', input)).toMatchObject({
      reason: 'unavailable',
    })
    expect(await generator('codex', async () => '不会').made.generate('topics', input)).toMatchObject({
      reason: 'failed',
    })
    let broken = true
    const { made } = generator('codex', async () => {
      if (broken) throw new Error('额度用完\n细节')
      return '{}'
    })
    expect(await made.generate('topics', input)).toMatchObject({ reason: 'failed', error: '额度用完' })
    broken = false
    expect(await made.generate('topics', input)).toMatchObject({ ok: true })
  })

  it('没有人在场时只用 API key，订阅登录和 agy 都不调', async () => {
    const alone = { ...input, attended: false }
    const reply = async () => '{}'
    for (const { made, codex, agy } of [
      generator('codex', reply),
      generator('agy', reply, { apiKey: true }),
      generator('codex', reply, { apiKey: true, local: true }),
    ]) {
      expect(await made.generate('topics', alone)).toMatchObject({ ok: false, reason: 'unattended' })
      expect(codex).not.toHaveBeenCalled()
      expect(agy).not.toHaveBeenCalled()
    }
    expect(await generator('codex', reply, { apiKey: true }).made.generate('topics', alone)).toMatchObject({ ok: true })
  })

  it('没有人在场又没用 API key 时连助手的状态都不查', async () => {
    const { made, usesLocalCodex, choose } = generator(null, async () => '')
    expect(await made.generate('topics', { ...input, attended: false })).toMatchObject({ reason: 'unattended' })
    expect(usesLocalCodex).not.toHaveBeenCalled()
    expect(choose).not.toHaveBeenCalled()
  })

  it('同一个插件一次只做一件', async () => {
    let done = (_: string) => {}
    const { made, codex } = generator('codex', () => new Promise((resolve) => (done = resolve)))
    const first = made.generate('topics', input)
    await vi.waitFor(() => expect(codex).toHaveBeenCalled())
    expect(await made.generate('topics', input)).toMatchObject({ reason: 'busy' })
    done('{}')
    expect(await first).toMatchObject({ ok: true })
  })

  it('只给全局插件，令牌不对、内容不对的不收', async () => {
    const callers: Record<string, PluginCaller> = {
      global: { pluginId: 'topics', projectId: null },
      own: { pluginId: 'editor', projectId: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV' },
    }
    const generate = vi.fn(async () => ({ ok: true as const, value: {}, model: 'm' }))
    const served = await startHttpServer((req, res) =>
      handleHostApi(
        { callerOf: (token) => (token ? callers[token] : undefined), projects: () => [], generate },
        req,
        res,
        new URL(req.url ?? '/', 'http://x').pathname,
      ),
    )
    undo.push(() => void served.close())
    const ask = (token: string, body: unknown) =>
      fetch(`${served.origin}${HOST_GENERATE_PATH}`, {
        method: 'POST',
        headers: { [PLUGIN_TOKEN_HEADER]: token },
        body: JSON.stringify(body),
      })
    expect((await ask('nobody', input)).status).toBe(401)
    expect((await ask('own', input)).status).toBe(403)
    expect((await ask('global', { prompt: '' })).status).toBe(400)
    expect(generate).not.toHaveBeenCalled()
    expect(HostGenerated.parse(await (await ask('global', input)).json()).ok).toBe(true)
    expect(generate).toHaveBeenCalledWith('topics', input)
  })
})
