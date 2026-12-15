import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { localized, parsePluginManifest } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { STAGES } from '../shared/api.ts'
import { verbatim } from './climb-plan.ts'
import { toolsFor } from './mcp.ts'
import { baseline, mainChanged, mainUsage, mcpInstructions, noMain, noStyle } from './mcp-guide.ts'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const parsed = parsePluginManifest(JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8')))
const manifest = parsed.ok ? parsed.manifest : null
const guide = (manifest?.agentGuide ?? []).map((part) => readFileSync(path.join(root, part.file), 'utf8')).join('\n\n')
const skillsDir = path.join(root, manifest?.skills ?? 'skills')
const skills = Object.fromEntries(
  readdirSync(skillsDir).map((name) => [name, readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8')]),
)
const titles: Record<string, string> = {
  拆分镜: 'storyboard-rough',
  分镜爬坡: 'storyboard-climb',
}
const elsewhere: Record<string, string> = {
  做设计: 'shotlist-design',
  样片爬坡: 'video-climb',
}

const notes = readFileSync(path.join(root, 'agent/notes.md'), 'utf8')

function sectionsOf(text: string) {
  return [...text.matchAll(/^##\s+(.+)$/gm)].map((match) => match[1]?.trim())
}

describe('分镜给助手的流程和目录、skill', () => {
  it('流程和目录短，含分镜数据模型，每一步在清单的环节上标 skill、爬坡点名 skill；不是必须的顺序', () => {
    expect(parsed.ok).toBe(true)
    expect([...guide].length).toBeLessThan(1600)
    expect(guide).toContain('## 分镜数据模型')
    expect(guide).toContain('第 4 个分镜')
    const declared = (manifest?.stages ?? []).map((stage) => stage.skill)
    expect(declared).toEqual(['storyboard-rough'])
    for (const name of declared) expect(skills).toHaveProperty(name as string)
    expect(guide).toContain('storyboard-climb')
    expect(guide).toContain('不是必须的顺序')
    expect(manifest?.agentGuide.filter((part) => part.flow).map((part) => part.file)).toEqual(['agent/flow.md'])
  })

  it('每个 skill 开头写 name（和目录名一样）和什么时候用', () => {
    for (const [folder, text] of Object.entries(skills)) {
      expect(text).toMatch(new RegExp(`^---\\nname: ${folder}\\ndescription: \\S`))
    }
  })

  it('每个 skill 在 metadata 里写界面上的名字（和点名它时一样）和一句话', () => {
    for (const [title, folder] of Object.entries(titles)) {
      expect(skills[folder]).toMatch(new RegExp(`\\nmetadata:\\n  title: ${title}\\n  summary: \\S[^\\n]*\\n---\\n`))
    }
  })

  it('只写规矩：没有代码样例，不点名模型', () => {
    const all = [guide, ...Object.values(skills)].join('\n')
    expect(all).not.toMatch(/```|<div|gsap\.|=>|\bconst\b|\{\{/)
    expect(all).not.toMatch(/Claude|Codex|GPT|Opus|Sonnet|Haiku/)
  })

  it('工具说明、情况提示点名的 skill 和节都有', () => {
    const pointers = [mcpInstructions(), noStyle(), noMain(), mainChanged(), guide, ...Object.values(skills)]
    for (const text of pointers)
      for (const [, title, name, section] of text.matchAll(/skill『([^』]+)』（([a-z-]+)）(?:的「([^」]+)」)?/g)) {
        expect(titles[title as string] ?? elsewhere[title as string]).toBe(name)
        if (section) expect(sectionsOf(skills[name as string] ?? '')).toContain(section)
      }
  })

  it('读主风格时点名的环节就是清单里声明的，名字对得上', () => {
    const declared = new Map((manifest?.stages ?? []).map((stage) => [stage.id, localized(stage.name, 'zh')]))
    expect([...declared.keys()]).toEqual(Object.values(STAGES))
    for (const [id, name] of declared) expect(notes).toContain(`${name} ${id}`)
    expect(skills['storyboard-rough']).toContain(`「${declared.get(STAGES.rough)}」（${STAGES.rough}）`)
  })

  it('底线全文只在「主风格和底线」一处，和代码里的一份一样；skill 都指向它', () => {
    expect(notes).toMatch(/^## 主风格和底线\n/)
    expect(notes).toContain(`底线风格改不了（必须守）：${baseline().join('、')}`)
    expect(verbatim().startsWith(baseline()[0])).toBe(true)
    for (const text of [guide, ...Object.values(skills)])
      expect(text.split(baseline()[0]).length).toBeLessThanOrEqual(2)
    expect(guide.split(baseline()[0])).toHaveLength(2)
    for (const name of ['storyboard-rough', 'storyboard-climb']) expect(skills[name]).toContain('『主风格和底线』')
  })

  it('先读哪一节、挑风格、沿用上个项目的主风格只在「主风格和底线」写全文，skill 和情况提示指向它', () => {
    expect(notes).toContain('get_usage 读它这一步那一节')
    expect(notes).toMatch(
      /挑风格：mainStyle 带 inherited 时默认沿用不问[^\n]*还没定主风格（mainStyleMissing）时必须先问负责人/,
    )
    const others = [guide.replace(notes, ''), mainUsage(), noMain(), noStyle(), ...Object.values(skills)]
    for (const text of others) {
      expect(text).not.toMatch(
        /get_usage 读它这一步|list_styles 列出|style\.noMain|mainStyleMissing|styleMissing|原样写 inherited/,
      )
    }
    for (const text of [mainUsage(), noMain(), noStyle()]) expect(text).toContain('『主风格和底线』')
    expect(noMain()).toContain('「挑风格」')
    expect(noStyle()).toContain('「挑风格」')
    expect(notes).not.toMatch(/读了哪几章/)
  })

  it('回复怎么写照工作台的「做和停」，各处不再各写一遍读了哪几章', () => {
    for (const text of [guide, mainUsage(), ...Object.values(skills)])
      expect(text).not.toMatch(/回复里(照「风格」)?写(照用法)?读了哪几章/)
  })

  it('风格分三级，负责人对这一条的话高于风格的倾向；不再写风格只管长相、只用 GSAP', () => {
    const all = [guide, ...Object.values(skills)].join('\n')
    expect(guide).toMatch(/必守必须守[^\n]*倾向默认照做[^\n]*参考学气质/)
    expect(guide).toContain('主风格必守 > 负责人对这一条的话和画面描述 > 风格倾向 > skill 通用做法 > 参考')
    expect(all).not.toMatch(/风格说了的听风格|做完照它查/)
    expect(all).not.toMatch(/风格只管|和风格无关|不引别的动画库|动画只用 GSAP/)
  })

  it('工具说明里不写规矩', () => {
    expect(mcpInstructions()).not.toMatch(/自查：|一帧一个主体|缓入缓出|内容区是/)
  })

  it('一条只叫分镜：流程、skill、工具说明里没有粗分镜、细分镜、4.2 这种镜头号', () => {
    const tools = JSON.stringify(toolsFor())
    for (const text of [guide, tools, ...Object.values(skills), JSON.stringify(manifest)])
      expect(text).not.toMatch(/粗分镜|细分镜|\d\.\d 这样|写作 \d\.\d|add_shots|look_at_keyframes|mark_built/)
  })
})
