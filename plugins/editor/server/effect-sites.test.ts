import path from 'node:path'
import { newEffectId } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import {
  EffectSites,
  effectEntrySlug,
  effectKeyOfSlug,
  effectSiteName,
  effectSlug,
  NOT_AN_EFFECT,
  STANDALONE_EFFECTS,
  siteOfBench,
} from './effect-sites.ts'

describe('效果演示的地址', () => {
  it('窗口的键换成剪辑里的地址，再换回来', () => {
    const id = newEffectId()
    expect(effectSlug(id)).toBe(`fx-${id}`)
    expect(effectSlug(`${id}@draft`)).toBe(`fx-${id}-draft`)
    expect(effectKeyOfSlug(`fx-${id}-draft`)).toBe(`${id}@draft`)
    expect(effectKeyOfSlug(`fx-${id}`)).toBe(id)
    expect(effectKeyOfSlug('~abc')).toBeNull()
    expect(effectSlug('../x')).toBeNull()
    expect(effectEntrySlug(new URLSearchParams({ effect: id, owner: 'thr_1' }))).toBe(`fx-${id}`)
  })

  it('试做台目录拆成根和项目目录，各条效果、各版不重名', () => {
    const id = newEffectId()
    const site = siteOfBench(`fx-${id}`, {
      ok: true,
      id,
      name: '卡片',
      draft: false,
      version: 3,
      dir: `/c/effects/bench/${id}/v3`,
    })
    expect(site.root).toBe('/c/effects/bench')
    expect(site.project).toEqual({ engine: 'hyperframes', dir: `${id}/v3` })
    expect(path.join(site.root, site.project.dir)).toBe(`/c/effects/bench/${id}/v3`)
    expect(effectSiteName(site)).toBe('效果「卡片」 · 第 3 版')
    expect(effectSiteName({ ...site, draft: true })).toBe('效果「卡片」 · 整理中')
  })

  it('向风格插件要目录；没在工作台里、地址不对时说原因', async () => {
    const id = newEffectId()
    const asked: string[] = []
    const sites = new EffectSites({
      callPlugin: async (projectId, pluginId, wanted) => {
        asked.push(`${projectId}:${pluginId}:${wanted}`)
        return Response.json({ ok: true, id, name: '卡片', draft: true, version: null, dir: `/c/bench/${id}/draft` })
      },
    })
    const opened = await sites.open(`fx-${id}-draft`)
    expect(typeof opened === 'string' ? opened : opened.project.dir).toBe(`${id}/draft`)
    expect(asked).toEqual([`null:styles:api/effects/${id}/bench?draft=1`])
    expect(sites.site(`fx-${id}-draft`)?.name).toBe('卡片')
    expect(await sites.open('fx-nope')).toBe(NOT_AN_EFFECT())
    expect(await new EffectSites(null).open(`fx-${id}`)).toBe(STANDALONE_EFFECTS())
    const missing = new EffectSites({
      callPlugin: async () => Response.json({ ok: false, error: '效果库里没有这条效果' }),
    })
    expect(await missing.open(`fx-${id}`)).toBe('效果库里没有这条效果')
  })
})
