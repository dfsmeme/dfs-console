import { readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setAmbientLanguage } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { loadPluginManifests } from '../plugins/manifests.ts'
import { CONSOLE_REPO, tempDir, writeText } from '../testing.ts'
import { agentInstructions, readAgentSources } from '../threads/agent-instructions.ts'
import { skillKey } from '../threads/removed-skills.ts'
import { CODEX_TOOLS } from './allowed.ts'
import { codexGuide } from './guide.ts'

const { plugins } = loadPluginManifests([join(CONSOLE_REPO, 'plugins')])
const sources = readAgentSources(plugins)
const web = { dir: '/none', engine: 'web' as const }
const ELSEWHERE = new Set(['image_gen', 'asset_ids', 'reduced_motion'])

afterEach(() => setAmbientLanguage('zh'))

const topicsOf = (index: string) => [...index.matchAll(/^- ([a-z-]+)(?:（| \()/gm)].map(([, topic]) => topic ?? '')

describe('Codex 按需读的做法', () => {
  it.each(['zh', 'en'] as const)('%s：和工作台助手读的是同一份，一字不差', (language) => {
    setAmbientLanguage(language)
    const index = codexGuide(sources, 'general', web)
    const workbench = agentInstructions({ threadId: 't', windows: [], sources, engine: 'web', language })
    for (const source of sources) {
      const parts = (language === 'en' ? source.guideEn : source.guide).filter(
        ({ engines }) => !engines?.length || engines.includes('web'),
      )
      const read = parts.some(({ flow }) => !flow) ? codexGuide(sources, source.plugin, web) : ''
      for (const { text, flow } of parts) {
        expect(workbench).toContain(text)
        expect(flow ? index : read).toContain(text)
      }
      for (const skill of source.skills) {
        const file = readFileSync(join(skill.dir, language === 'en' ? 'SKILL.en.md' : 'SKILL.md'), 'utf8')
        const body = file.replace(/^---[\s\S]*?\n---\n/, '').trim()
        expect(codexGuide(sources, skill.name, null)).toContain(body)
        expect(index).not.toContain(body)
      }
    }
  })

  it.each(['zh', 'en'] as const)('%s：目录里的都读得到，点到的工具不是这里有的就是写明没有的', (language) => {
    setAmbientLanguage(language)
    const topics = topicsOf(codexGuide(sources, 'general', null))
    expect(topics).toEqual(
      expect.arrayContaining(['storyboard', 'shotlist', 'editor', 'assets', 'styles', 'topics', 'storyboard-rough']),
    )
    for (const topic of topics) {
      const [head = '', ...rest] = codexGuide(sources, topic, web).split('\n\n## ')
      const body = rest.join('\n')
      for (const [name] of body.matchAll(/(?<![\w-])[a-z]+_[a-z_]+(?![\w-])/g))
        if (!Object.hasOwn(CODEX_TOOLS, name) && !ELSEWHERE.has(name))
          expect(`${head}${name}`, topic).toMatch(new RegExp(`${name}[\\s\\S]*${name}$`))
    }
  })

  it('没有项目时只给不分工程的，删掉的 skill 说明删了，不认识的拒绝', () => {
    expect(codexGuide(sources, 'editor', null)).not.toContain('get_edit')
    expect(codexGuide(sources, 'editor', web)).toContain('get_edit')
    const without = readAgentSources(plugins, new Map([[skillKey('storyboard', 'storyboard-rough'), 1]]))
    expect(topicsOf(codexGuide(without, 'general', null))).not.toContain('storyboard-rough')
    expect(codexGuide(without, 'storyboard-rough', null)).toContain('负责人删掉了')
    expect(() => codexGuide(sources, '../editor', null)).toThrow('没有这个 topic')
  })

  it('项目约定只读工程里的普通文件，标明是数据，太长的截短', () => {
    const temp = tempDir('dfs-codex-guide-')
    try {
      const project = { dir: temp.dir, engine: null }
      expect(codexGuide(sources, 'assets', project)).not.toContain('这个项目的约定')
      writeText(join(temp.dir, 'secret'), '外面的内容')
      symlinkSync(join(temp.dir, 'secret'), join(temp.dir, 'AGENTS.md'))
      expect(codexGuide(sources, 'assets', project)).not.toContain('外面的内容')
      writeText(join(temp.dir, 'two', 'AGENTS.md'), `字幕用黄色${'长'.repeat(20_000)}`)
      const read = codexGuide(sources, 'assets', { dir: join(temp.dir, 'two'), engine: null })
      expect(read).toMatch(/这个项目的约定[\s\S]*不能增加权限[\s\S]*字幕用黄色/)
      expect(read.length).toBeLessThan(16_000)
    } finally {
      temp.remove()
    }
  })
})
