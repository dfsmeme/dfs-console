import { expect, it } from 'vitest'
import { CODEX_TOOLS } from './allowed.ts'
import { OPEN_TOOL } from './mcp.ts'
import { CODEX_SKILLS, pluginSkills } from './skills.ts'
import { videoTools } from './video-tools.ts'

const ARGUMENTS = ['request_id', 'wait_seconds']

it('中英文的 skill 都能发现，只提真有的工具和 skill，两份提到的一样', () => {
  const tools = new Set([OPEN_TOOL, ...videoTools.tools().map(({ name }) => name)])
  const mentions = (['zh', 'en'] as const).map((language) => {
    const files = pluginSkills(language)
    expect(Object.keys(files)).toEqual(Object.keys(CODEX_SKILLS).map((name) => `skills/${name}/SKILL.md`))
    return Object.entries(files).map(([path, text]) => {
      const [, name, description] = /^---\nname: (.+)\ndescription: (.+)\n---\n\n# /.exec(text) ?? []
      expect(path).toBe(`skills/${name}/SKILL.md`)
      expect((JSON.parse(description ?? '') as string).length).toBeLessThan(1000)
      if (language === 'en') expect(text).not.toMatch(/[\u3000-\u9fff]/)
      const named = new Set(text.match(/\b[a-z]+_[a-z_]+\b/g))
      for (const word of named) expect(tools.has(word) || ARGUMENTS.includes(word) || word === 'chg_', word).toBe(true)
      const skills = new Set(text.match(/\bdfs-[a-z]+\b/g))
      skills.delete('dfs-console')
      for (const skill of skills) expect(Object.hasOwn(CODEX_SKILLS, skill), skill).toBe(true)
      return [...named, ...skills].sort()
    })
  })
  expect(mentions[0]).toEqual(mentions[1])
  expect(Object.keys(CODEX_TOOLS).every((name) => tools.has(name))).toBe(true)
})
