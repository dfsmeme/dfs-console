import { readFileSync } from 'node:fs'
import path from 'node:path'
import { localized } from '@dfs/contracts'
import { withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { readAgentGuide, sectionsOf, toolListing } from '@dfs/plugin-server/test-agent'
import { describe, expect, it } from 'vitest'
import { CHARS_PER_SECOND, SILENT_SHOT_SECONDS } from '../shared/animatic.ts'
import { PLUGIN_API_VERSION, STAGES } from '../shared/api.ts'
import { mcpText } from './agent-text/mcp.ts'
import { toolsFor } from './mcp.ts'
import { keyframeFormat, mcpInstructions } from './mcp-guide.ts'

const { apiVersion, manifest, guide, skills, skillsDir } = readAgentGuide(import.meta.url)

const titles: Record<string, string> = {
  做设计: 'shotlist-design',
  做样片: 'shotlist-animatic',
}
const elsewhere: Record<string, string> = {
  参照效果: 'effect-reference',
  拆分镜: 'storyboard-rough',
}

function section(text: string, title: string) {
  const start = text.indexOf(`## ${title}`)
  const next = text.indexOf('\n## ', start + 1)
  return text.slice(start, next < 0 ? undefined : next)
}

it('清单里的接口版本和代码里的一致', () => {
  expect(apiVersion).toBe(PLUGIN_API_VERSION)
})

it('中英文工具的参数约束相同，说明不同，英文说明和参数中没有中文', () => {
  const zh = toolListing('zh', toolsFor, mcpInstructions)
  const en = toolListing('en', toolsFor, mcpInstructions)
  expect(en.schema).toEqual(zh.schema)
  expect(en.texts).not.toEqual(zh.texts)
  expect([...en.texts, en.instructions].filter((text) => /[㐀-鿿　-〿！-｠]/.test(text))).toEqual([])
})

describe('镜头表给助手的说明和 skill', () => {
  it('只有一段数据模型，短；清单声明设计镜头、做样片两个环节，各指一个 skill', () => {
    expect([...guide].length).toBeLessThan(800)
    expect(guide).toMatch(/^## 镜头表数据模型\n/)
    expect(manifest.agentGuide.some((part) => part.flow)).toBe(false)
    const stages = manifest.stages
    expect(stages.map((stage) => stage.id)).toEqual(Object.values(STAGES))
    expect(stages.map((stage) => localized(stage.name, 'zh'))).toEqual(['设计镜头', '做样片'])
    expect(stages.map((stage) => stage.skill)).toEqual(['shotlist-design', 'shotlist-animatic'])
    for (const stage of stages) expect(skills).toHaveProperty(stage.skill as string)
  })

  it('每个 skill 开头写 name（和目录名一样）、什么时候用，metadata 写界面上的名字和一句话', () => {
    for (const [folder, text] of Object.entries(skills))
      expect(text).toMatch(new RegExp(`^---\\nname: ${folder}\\ndescription: \\S`))
    for (const [title, folder] of Object.entries(titles))
      expect(skills[folder]).toMatch(new RegExp(`\\nmetadata:\\n  title: ${title}\\n  summary: \\S[^\\n]*\\n---\\n`))
  })

  it('只写规矩：没有代码样例，不点名模型；不再有粗分镜、4.2、已制作、怎么动和过渡两个字段', () => {
    const all = [guide, ...Object.values(skills)].join('\n')
    expect(all).not.toMatch(/```|<div|gsap\.|=>|\bconst\b|\{\{/)
    expect(all).not.toMatch(/Claude|Codex|GPT|Opus|Sonnet|Haiku/)
    expect(all).not.toMatch(/粗分镜|细分镜|4\.2|已制作|未制作|mark_built|transition|get_storyboard|designChanges/)
  })

  it('估时长的数和代码里的一样', () => {
    expect(skills['shotlist-animatic']).toContain(`没写的 ${SILENT_SHOT_SECONDS} 秒`)
    expect(CHARS_PER_SECOND).toBeGreaterThanOrEqual(4)
    expect(CHARS_PER_SECOND).toBeLessThanOrEqual(5)
  })

  it('读主风格照分镜表的『主风格和底线』，点名的环节就是清单里的', () => {
    const declared = new Map(manifest.stages.map((stage) => [stage.skill, stage]))
    for (const [folder, stage] of declared) {
      expect(skills[folder as string]).toContain('『主风格和底线』')
      expect(skills[folder as string]).toContain(`「${localized(stage.name, 'zh')}」（${stage.id}）`)
    }
  })

  it('工具说明、情况提示点名的 skill 和节都有', () => {
    const pointers = [
      mcpInstructions(),
      keyframeFormat(),
      ...Object.values(withAgentLanguage('zh', () => mcpText.zh)).filter((value) => typeof value === 'string'),
      ...Object.values(skills),
    ] as string[]
    for (const text of pointers)
      for (const [, title, name, part] of text.matchAll(/skill『([^』]+)』（([a-z-]+)）(?:的「([^」]+)」)?/g)) {
        const own = titles[title as string]
        expect(own ?? elsewhere[title as string]).toBe(name)
        if (own && part) expect(sectionsOf(skills[name as string] ?? '')).toContain(part)
      }
  })

  it('动效：分镜头里的、接缝、长动效三种写，每处接缝要有只挂这两个镜头的接缝动效；挂了效果先读、只在点名时挂', () => {
    const motions = section(skills['shotlist-design'] ?? '', '动效')
    expect(motions).toMatch(/按管的事分三种写，一条只管一种/)
    expect(motions).toMatch(/镜头里的：挂这一个镜头[^\n]*有要动的才写/)
    expect(motions).toMatch(/长动效：[^\n]*只写一路留着的是哪样东西[^\n]*不出现镜头 ID，不写"某个接某个时"/)
    expect(motions).toMatch(
      /每两个相邻镜头之间的接缝都要有一条只挂这两个镜头的接缝动效，长动效里面的接缝也要有[^\n]*长动效不算/,
    )
    expect(motions).not.toMatch(/只靠一条长动效盖住的接缝/)
    expect(motions).toMatch(/设计完、改完镜头[^\n]*openSeams/)
    expect(motions).toMatch(/get_effect[^\n]*effect-reference[^\n]*回复里写照了这条效果/)
    expect(motions).toMatch(/没点名时不去用效果库/)
  })

  it('接力：接缝写哪一块穿过去、不写整页换场，长动效只写一路留着的；自查查同名的块和接缝串；样板和子会话定下名字', () => {
    const design = skills['shotlist-design'] ?? ''
    const motions = section(design, '动效')
    expect(motions).toMatch(/接缝的动效写哪一块穿过去[^\n]*data-name[^\n]*同一个 data-name/)
    expect(motions).toMatch(/不写整页滑出、清场、右侧切入[^\n]*先改关键帧[^\n]*铺满的实拍、录屏[^\n]*写明硬切/)
    expect(motions).toMatch(/不写某个镜头里弹出什么、某处接缝怎么接[^\n]*每张关键帧里都有/)
    expect(section(design, '自查')).toMatch(
      /至少有一个同名的块[^\n]*unrelayedSeams[^\n]*look_at_keyframes[^\n]*keptThrough[^\n]*长动效的文字里没有镜头 ID、没有一处处接缝/,
    )
    const many = section(design, '镜头多时')
    expect(many).toMatch(/写每处接缝的动效和镜头里的动效/)
    expect(many).toMatch(/写组里每处接缝的动效（长动效里面的接缝也写）和镜头里的动效[^\n]*不动长动效/)
    expect(many).toMatch(/组内的接缝照「动效」写哪一块穿过去[^\n]*组首、组尾照长动效和样板定下的名字/)
    expect(design).toMatch(/块按画面里的东西命名[^\n]*不带序号和位置/)
    expect(design).toMatch(/不编不存在的素材 ID，material:<id> 只用分镜表里挂了的素材/)
  })

  it('样片的动效标记：HyperFrames 开头和结尾各一个标签，Remotion 一个只占时间的 Sequence', () => {
    const writing = section(skills['shotlist-animatic'] ?? '', '写法')
    expect(writing).toMatch(/motion: 加动效 ID[^\n]*结尾一个 motion: 加动效 ID 再加 :end/)
    expect(writing).toMatch(
      /Remotion 是一个只占时间、里面什么都不放的 Sequence，name 写 motion: 加动效 ID，可以和别的重叠/,
    )
    expect(writing).toContain('shot: 加镜头 ID')
    expect(section(skills['shotlist-animatic'] ?? '', '从哪做到哪')).toMatch(/最后一个有标记的镜头的下一个起/)
  })

  it('静态样板只在整片方案里画关键帧、不写镜头里和接缝的动效；镜头多时先定样子、按连续的镜头分组派子会话、不停下等看，最后补交界的接缝', () => {
    const sample = section(skills['shotlist-design'] ?? '', '静态样板')
    expect(sample).toMatch(/只在整片方案里、超过 6 个分镜时做/)
    expect(sample).toMatch(/先把整片切成镜头（只定对着哪几句），写好跨几个镜头的长动效/)
    expect(sample).toMatch(/连续镜头（约 3–5 个[^\n]*画关键帧/)
    expect(sample).toContain('这一步不写镜头里和接缝处的动效')
    const many = section(skills['shotlist-design'] ?? '', '镜头多时')
    expect(many).toMatch(/超过 6 个分镜时这样做，中间不停下等看/)
    expect(many).toMatch(/有静态样板的，先给样板补完每处接缝的动效和镜头里的动效/)
    expect(many).not.toMatch(/停下交代|负责人说接着做/)
    expect(many).toMatch(/按连续的镜头（不按分镜）约 10 个一组[^\n]*delegate_task[^\n]*isolation 用 shared/)
    expect(many).toMatch(/只做该组.*不再切镜头/)
    expect(many).toMatch(/样板（给 ID）.*镜头 ID 和版本.*前后各一镜只读.*版本冲突重读核对/)
    expect(many).toMatch(/各组完成后，你独自补上组和组交界的接缝的动效/)
    const english = readFileSync(path.join(skillsDir, 'shotlist-design/SKILL.en.md'), 'utf8')
    for (const text of [many, section(english, 'Many shots')]) {
      expect(text).toMatch(/orchestrator_capabilities.*delegate_task.*shared/)
      expect(text).toMatch(/get_shot_list.*task_status.*thread_send.*look_at_keyframes/)
    }
    const step = manifest.stages.find((stage) => stage.id === STAGES.design)
    expect(localized(step?.guide, 'zh')).toBe('镜头多时照 skill 分组派子对话并行做')
  })

  it('工具说明里不写规矩：自查、排版、怎么动只在 skill 里', () => {
    const tools = [mcpInstructions(), keyframeFormat(), JSON.stringify(withAgentLanguage('zh', () => toolsFor()))]
    expect(tools.join('\n')).not.toMatch(/自查：|一帧一个主体|缓入缓出|内容区是/)
  })
})
