import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { type PluginManifest, parsePluginManifest } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { skillIndexText } from '../agents/skills.ts'
import { openDatabase } from '../db.ts'
import { loadPluginManifests } from '../plugins/manifests.ts'
import { CONSOLE_REPO, tempDir, writeText } from '../testing.ts'
import {
  agentInstructions,
  agentInstructionsView,
  guideText,
  materializeSkills,
  readAgentSources,
  wrapViewContext,
} from './agent-instructions.ts'
import { panelWindows } from './link-instructions.ts'
import { removedSkills, removeSkill, restoreSkill, skillKey } from './removed-skills.ts'

const temps: { remove: () => void }[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function manifest(id: string, fields: Record<string, unknown>): PluginManifest {
  const parts = fields.agentGuide as Record<string, unknown>[] | undefined
  const parsed = parsePluginManifest({
    id,
    name: id === 'board' ? '分镜' : '剪辑',
    scope: 'project',
    command: ['node', 'x', '{repoDir}', '{port}', '{base}'],
    health: 'h',
    ...fields,
    ...(parts ? { agentGuide: parts.map((part) => ({ title: '话题', summary: '一句话', ...part })) } : {}),
  })
  if (!parsed.ok) throw new Error(parsed.problem)
  return parsed.manifest
}

function plugin(id: string, files: Record<string, string>, fields: Record<string, unknown>) {
  const temp = tempDir('dfs-guide-')
  temps.push(temp)
  for (const [file, text] of Object.entries(files)) writeText(join(temp.dir, file), text)
  return { manifest: manifest(id, fields), dir: temp.dir }
}

function skill(name: string, description: string, body = '正文', metadata = '') {
  return `---\nname: ${name}\ndescription: ${description}\n${metadata}---\n\n# ${name}\n\n${body}\n`
}

function scratch() {
  const temp = tempDir('dfs-skills-')
  temps.push(temp)
  return temp.dir
}

describe('流程和目录', () => {
  it('按清单读各插件的几段，读不到、太长的记下原因', () => {
    const board = plugin(
      'board',
      { 'agent/flow.md': '## 流程\n\n先文案。\n', 'agent/long.md': '字'.repeat(2001) },
      {
        agentGuide: [{ file: 'agent/flow.md' }, { file: 'agent/long.md' }, { file: 'agent/gone.md' }],
      },
    )
    const [source] = readAgentSources([board, plugin('quiet', {}, {})])
    expect(source?.plugin).toBe('board')
    expect(source?.guide.map((part) => [part.text.slice(0, 5), part.problem])).toEqual([
      ['## 流程', null],
      ['字字字字字', expect.stringContaining('超过 2000 字')],
      ['', expect.stringContaining('agent/gone.md 读取失败')],
    ])
  })

  it('限定引擎的一段只在项目用这种引擎时给，没有项目目录时不提', () => {
    const board = plugin(
      'board',
      { 'a.md': '## 流程', 'b.md': '4. 做样片', 'c.md': '## 截帧：HyperFrames' },
      {
        agentGuide: [
          { file: 'a.md' },
          { file: 'b.md', engines: ['hyperframes', 'remotion'] },
          { file: 'c.md', engines: ['hyperframes'] },
        ],
      },
    )
    const sources = readAgentSources([board])
    expect(guideText(sources, null)).toContain('## 流程')
    expect(guideText(sources, null)).not.toContain('做样片')
    expect(guideText(sources, 'remotion')).toContain('4. 做样片')
    expect(guideText(sources, 'remotion')).not.toContain('HyperFrames')
    expect(guideText(sources, 'hyperframes')).toContain('## 截帧：HyperFrames')
    expect(guideText([], 'hyperframes')).toBe('')
  })

  it('工作台说明在前，各插件的流程和目录按清单的先后接在后面', () => {
    const sources = readAgentSources([
      plugin('board', { 'a.md': '## 拆粗分镜' }, { agentGuide: [{ file: 'a.md' }] }),
      plugin('cut', { 'a.md': '## 在剪辑里改' }, { agentGuide: [{ file: 'a.md' }] }),
    ])
    const text = agentInstructions({ threadId: 'thr_1', windows: [], sources, engine: null })
    expect(text.indexOf('# 工作台说明')).toBe(0)
    expect(text).toContain('当前对话是 /t/thr_1')
    expect(text.indexOf('## 读消息')).toBeLessThan(text.indexOf('## 做和停'))
    expect(text.indexOf('## 做和停')).toBeLessThan(text.indexOf('## 回复里的链接'))
    expect(text.indexOf('## 回复里的链接')).toBeLessThan(text.indexOf('# 做片子的流程和目录'))
    expect(text.indexOf('# 做片子的流程和目录')).toBeLessThan(text.indexOf('## 拆粗分镜'))
    expect(text.indexOf('## 拆粗分镜')).toBeLessThan(text.indexOf('## 在剪辑里改'))
  })

  it('做和停对所有会话都给：没有插件的、子会话的工作树里的都有，工作树紧跟定位在读消息之前，子任务只交回结果', () => {
    const bare = agentInstructions({ threadId: 'thr_1', windows: [], sources: [], engine: null })
    const child = agentInstructions({
      threadId: 'thr_2',
      windows: [],
      sources: [],
      engine: null,
      worktree: { branch: 'dfs/thr_2', dir: '/w/thr_2', mainDir: '/p' },
    })
    expect(child.indexOf('## 工作树')).toBeGreaterThan(0)
    expect(child.indexOf('## 工作树')).toBeLessThan(child.indexOf('## 读消息'))
    for (const text of [bare, child]) {
      expect(text).toContain('到出片为止，不做发布')
      expect(text).toContain('## 做和停')
      expect(text).toContain('做完就停，不要顺着流程往下做下一步')
      expect(text).toContain('派给你的子任务做完只交回结果，不提议下一步')
    }
  })

  it('回复先写结果和要负责人定的事，过程一两句，页面上看得到的不再列', () => {
    const text = agentInstructions({ threadId: 'thr_1', windows: [], sources: [], engine: null })
    const work = text.slice(text.indexOf('## 做和停'), text.indexOf('## 回复里的链接'))
    expect(work).toContain('回复先写结果和要负责人看、要负责人定的事')
    expect(work).toContain('合成一两句')
    expect(work).toContain('不要再列一遍，用链接指过去')
  })

  it('中英文开头同配置稳定，只列技能入口，窗口清单不夹会话 ID', () => {
    const { plugins } = loadPluginManifests([join(CONSOLE_REPO, 'plugins')])
    const sources = readAgentSources(plugins)
    const windows = panelWindows(plugins.map((plugin) => plugin.manifest))
    for (const language of ['zh', 'en'] as const) {
      const opening = (threadId: string) =>
        agentInstructions({ language, threadId, windows, sources, engine: 'hyperframes' })
      const text = opening('thr_a')
      expect(opening('thr_a')).toBe(text)
      expect(opening('thr_b')).toBe(text.replaceAll('/t/thr_a', '/t/thr_b'))
      expect(text.indexOf('editor.viewer')).toBeLessThan(text.indexOf('/t/thr_a'))
      expect(text.match(/^## (读消息|Reading messages)$/gm)).toHaveLength(1)
      expect(text).toContain('shotlist-design')
      expect(text).not.toMatch(/^## (静态样板|Static sample|skill 索引|Skill index|工作树|Worktree)$/m)
    }
  })

  it('仓库里的插件拼出的开头说明里，底线和主风格的规矩全文只有一份，别处都指向它', () => {
    const { plugins } = loadPluginManifests([join(CONSOLE_REPO, 'plugins')])
    const sources = readAgentSources(plugins)
    for (const engine of [null, 'hyperframes', 'remotion'] as const) {
      const text = agentInstructions({ threadId: 'thr_1', windows: [], sources, engine })
      expect(text.match(/底线风格改不了（必须守）：/g)).toHaveLength(1)
      expect(text.match(/口播只从文案原样取/g)).toHaveLength(1)
      expect(text.match(/get_usage 读它这一步那一节/g)).toHaveLength(1)
      expect(text).not.toMatch(/读主风格的总述|读它的总述/)
      expect(text.match(/挑风格：/g)).toHaveLength(1)
      expect(text.match(/list_styles/g)).toHaveLength(1)
      expect(text).toContain('## 分镜数据模型')
      expect(text).toContain('## 镜头表数据模型')
      expect(text).toContain('叫"第 6 个镜头"')
      if (engine) expect(text).toContain('主风格照『主风格和底线』读「在剪辑里改」')
    }
  })

  it('照清单的标记排：流程的开场白接上照环节生成的步骤行，再是通用的段，最后是挂在步骤上的段按步骤的先后', () => {
    const sources = readAgentSources([
      plugin('assets', { 'find.md': '## 找素材' }, { agentGuide: [{ file: 'find.md' }] }),
      plugin(
        'cut',
        {
          'edit.md': '## 在剪辑里改',
          'frames.md': '## 截帧',
          'odd.md': '## 没声明的步骤',
          'skills/cut-climb/SKILL.md': skill('cut-climb', '爬坡时读', '正文', 'metadata:\n  title: 样片爬坡\n'),
        },
        {
          agentGuide: [
            { file: 'odd.md', stage: 'nowhere' },
            { file: 'edit.md', stage: 'edit' },
            { file: 'frames.md', stage: 'edit', engines: ['hyperframes'] },
          ],
          skills: 'skills',
          stages: [
            { id: 'edit', name: '在剪辑里改', summary: '改工程', order: 40, engines: ['hyperframes'] },
            { id: 'render', name: '出片', summary: '渲染成片。', order: 50 },
          ],
        },
      ),
      plugin(
        'board',
        {
          'flow.md': '## 做片子的流程\n\n常见的做法。',
          'notes.md': '## 主风格和底线',
          'design.md': '## 设计的补充',
          'skills/rough/SKILL.md': skill('rough', '拆粗分镜时读', '正文', 'metadata:\n  title: 拆粗分镜\n'),
          'skills/bad/SKILL.md': '没有开头',
        },
        {
          agentGuide: [{ file: 'design.md', stage: 'design' }, { file: 'notes.md' }, { file: 'flow.md', flow: true }],
          skills: 'skills',
          stages: [
            { id: 'rough', name: '拆粗分镜', summary: '把文案拆成粗分镜', order: 10, skill: 'rough' },
            { id: 'design', name: '设计镜头', summary: '画关键帧。', order: 20, skill: 'bad', guide: '多时先做样板' },
            { id: 'animatic', name: '做样片', summary: '写动画', order: 30, skill: 'gone', engines: ['hyperframes'] },
          ],
        },
      ),
    ])
    const headings = (text: string) => [...text.matchAll(/^## (.+)$/gm)].map((match) => match[1])
    const full = guideText(sources, 'hyperframes')
    expect(headings(full)).toEqual([
      '做片子的流程',
      '主风格和底线',
      '找素材',
      '设计的补充',
      '在剪辑里改',
      '截帧',
      '没声明的步骤',
    ])
    expect(full).toContain(
      [
        '常见的做法。',
        '',
        '1. 拆粗分镜：把文案拆成粗分镜。先读 skill『拆粗分镜』（rough）',
        '2. 设计镜头：画关键帧；多时先做样板',
        '3. 做样片：写动画',
        '4. 在剪辑里改：改工程',
        '5. 出片：渲染成片',
      ].join('\n'),
    )
    const bare = guideText(sources, null)
    expect(bare).toContain('2. 设计镜头：画关键帧；多时先做样板\n3. 出片：渲染成片')
    expect(bare).not.toContain('做样片')
    expect(headings(bare)).not.toContain('截帧')
    const lone = plugin(
      'board',
      {
        'flow.md': '## 流程',
        'skills/rough/SKILL.md': skill('rough', '拆粗分镜时读', '正文', 'metadata:\n  title: 拆粗分镜\n'),
      },
      {
        agentGuide: [{ file: 'flow.md', flow: true }],
        skills: 'skills',
        stages: [{ id: 'rough', name: '拆粗分镜', summary: '拆', order: 10, skill: 'rough' }],
      },
    )
    expect(guideText(readAgentSources([lone], new Map([[skillKey('board', 'rough'), 1]])), null)).toContain(
      '1. 拆粗分镜：拆。先读 skill『拆粗分镜』（rough（已删掉））',
    )
    const view = agentInstructionsView([], sources).opening.filter((topic) => topic.source)
    expect(view.map((topic) => topic.id)).toEqual([
      'board/flow.md',
      'board/notes.md',
      'assets/find.md',
      'board/design.md',
      'cut/edit.md',
      'cut/frames.md',
      'cut/odd.md',
    ])
    expect(view[0]?.text).toContain('3. 做样片：写动画')
  })

  it('没有流程的开场白时不生成步骤行，各段照旧给', () => {
    const sources = readAgentSources([
      plugin(
        'board',
        { 'a.md': '## 主风格' },
        { agentGuide: [{ file: 'a.md' }], stages: [{ id: 'rough', name: '拆粗分镜', summary: '拆', order: 10 }] },
      ),
    ])
    expect(guideText(sources, null)).not.toContain('1. 拆粗分镜')
    expect(guideText(sources, null)).toContain('## 主风格')
  })

  it('仓库里的插件拼出的开头：流程在前，通用的段，再是剪辑的几段；只有一段爬坡', () => {
    const { plugins } = loadPluginManifests([join(CONSOLE_REPO, 'plugins')])
    const text = guideText(readAgentSources(plugins), 'hyperframes')
    expect([...text.matchAll(/^## (.+)$/gm)].map((match) => match[1])).toEqual([
      '做片子的流程',
      '分镜数据模型',
      '主风格和底线',
      '爬坡',
      '镜头表数据模型',
      '找素材',
      '风格库',
      '选题和资料',
      '在剪辑里改',
      '截帧',
      '量化检查',
      'HyperFrames 工程',
      '封面和发布准备',
    ])
    expect(text).toContain('3. 做样片：')
    expect(text).toMatch(
      /^整片交给你做（一路做到样片、给每个分镜做镜头、整片重做）时，先只交一次整片方案再停：[^\n]*超过 6 个分镜再画连续 3–5 个镜头的关键帧当静态样板[^\n]*叙事怎么推进[^\n]*画面怎么做、大约多长，附分镜表、镜头表和样板的链接[^\n]*只做其中一段、一处时不交方案/m,
    )
    expect(text).toContain('先读 skill『分镜爬坡』（storyboard-climb）')
    expect(text).toContain('先读 skill『样片爬坡』（video-climb）')
    expect(text).not.toContain('从第一个未制作的镜头按顺序往后做')
    expect(text).toMatch(
      /^2\. 设计镜头：[^\n]*镜头多时照 skill 分组派子对话并行做。先读 skill『做设计』（shotlist-design）$/m,
    )
    expect(guideText(readAgentSources(plugins), null)).not.toMatch(/\d\. 做样片/)
  })

  it.each(['zh', 'en'] as const)('新项目的开头和技能不提旧引擎；各引擎的写法只差最后一段（%s）', (language) => {
    const { plugins } = loadPluginManifests([join(CONSOLE_REPO, 'plugins')])
    const sources = readAgentSources(plugins)
    const web = guideText(sources, 'web', language)
    expect(web).not.toMatch(/hyperframes|remotion|gsap/i)
    expect(web).toContain('window.dfsVideo')
    const old = guideText(sources, 'hyperframes', language)
    const shared = web.slice(0, web.indexOf(language === 'zh' ? '## Web 工程' : '## Web project'))
    expect(old.startsWith(shared)).toBe(true)
    expect(old).not.toContain('window.dfsVideo')
  })

  it('页面记下的变化包在标签里', () => {
    expect(wrapViewContext('负责人改了第 2 条')).toBe('<view_context>\n负责人改了第 2 条\n</view_context>')
  })
})

describe('skill', () => {
  it('读插件的 skill 目录：名字、什么时候用；写错的、重名的记下原因', () => {
    const board = plugin(
      'board',
      {
        'skills/design/SKILL.md': skill('design', '做设计时先读'),
        'skills/design/ref.md': '附带的文件',
        'skills/bad/SKILL.md': '没有开头',
        'skills/other/SKILL.md': skill('different', '名字和目录不一样'),
      },
      { skills: 'skills' },
    )
    const cut = plugin('cut', { 'skills/design/SKILL.md': skill('design', '又一个') }, { skills: 'skills' })
    const [first, second] = readAgentSources([board, cut])
    expect(first?.skills.map((each) => [each.name, each.problem])).toEqual([
      ['bad', expect.stringContaining('name 和 description')],
      ['design', null],
      ['different', 'name 与目录名 other 不一致'],
    ])
    expect(first?.skills[1]?.description).toBe('做设计时先读')
    expect(second?.skills[0]?.problem).toContain('重名')
    const missing = plugin('cut', {}, { skills: 'skills' })
    expect(readAgentSources([missing])[0]?.problem).toContain('skill 目录 skills 读取失败')
  })

  it('界面上的名字和一句话取 metadata 的 title、summary，没写时用 name 和 description', () => {
    const board = plugin(
      'board',
      {
        'skills/design/SKILL.md': skill(
          'design',
          '做设计时先读',
          '正文',
          'metadata:\n  title: 做设计\n  summary: "画关键帧时读"\n',
        ),
        'skills/plain/SKILL.md': skill('plain', '没写 metadata'),
      },
      { skills: 'skills' },
    )
    const [design, plain] = readAgentSources([board])[0]?.skills ?? []
    expect([design?.title, design?.summary, design?.problem]).toEqual(['做设计', '画关键帧时读', null])
    expect([plain?.title, plain?.summary]).toEqual(['plain', '没写 metadata'])
  })

  it('能用的 skill 拷进工作台数据目录的一个插件目录：Claude 挂整个目录，Codex 用里面的 skills/', () => {
    const board = plugin(
      'board',
      { 'skills/design/SKILL.md': skill('design', '做设计时先读'), 'skills/design/ref.md': '附带' },
      { skills: 'skills' },
    )
    const root = scratch()
    const skills = materializeSkills(root, readAgentSources([board]))
    if (!skills) throw new Error('没有 skill')
    expect(skills.skillsRoot).toBe(join(skills.pluginDir, 'skills'))
    expect(JSON.parse(readFileSync(join(skills.pluginDir, '.claude-plugin', 'plugin.json'), 'utf8'))).toMatchObject({
      name: 'dfs',
    })
    expect(readFileSync(join(skills.skillsRoot, 'design', 'ref.md'), 'utf8')).toBe('附带')
    expect(skills.skills).toEqual([
      { name: 'design', description: '做设计时先读', file: join(skills.skillsRoot, 'design', 'SKILL.md') },
    ])
    expect(materializeSkills(root, readAgentSources([board]))?.pluginDir).toBe(skills.pluginDir)
    writeText(join(board.dir, 'skills/design/SKILL.md'), skill('design', '改过了'))
    const changed = materializeSkills(root, readAgentSources([board]), 'zh', new Set([skills.pluginDir]))
    expect(changed?.pluginDir).not.toBe(skills.pluginDir)
    expect(existsSync(skills.pluginDir)).toBe(true)
    expect(materializeSkills(root, [], 'zh', new Set([changed?.pluginDir ?? '']))).toBeNull()
    expect(existsSync(skills.pluginDir)).toBe(false)
    expect(existsSync(changed?.pluginDir ?? '')).toBe(true)
  })

  it('英文会话拷英文那份：同样的 skill 名单和文件名，SKILL.md 换成 SKILL.en.md 的内容，两种语言各一个目录', () => {
    const board = plugin(
      'board',
      {
        'skills/design/SKILL.md': skill('design', '做设计时先读'),
        'skills/design/SKILL.en.md': skill('design', 'Read before designing'),
        'skills/design/ref.md': '附带',
        'skills/design/ref.en.md': 'attached',
      },
      { skills: 'skills' },
    )
    const root = scratch()
    const zh = materializeSkills(root, readAgentSources([board]), 'zh')
    const en = materializeSkills(root, readAgentSources([board]), 'en', new Set([zh?.pluginDir ?? '']))
    if (!zh || !en) throw new Error('没有 skill')
    expect(en.pluginDir).not.toBe(zh.pluginDir)
    expect(en.skills.map((each) => each.name)).toEqual(zh.skills.map((each) => each.name))
    expect(en.skills[0]?.description).toBe('Read before designing')
    expect(readFileSync(join(en.skillsRoot, 'design', 'SKILL.md'), 'utf8')).toContain('Read before designing')
    expect(readFileSync(join(en.skillsRoot, 'design', 'ref.md'), 'utf8')).toBe('attached')
    expect(existsSync(join(en.skillsRoot, 'design', 'SKILL.en.md'))).toBe(false)
    expect(readFileSync(join(zh.skillsRoot, 'design', 'SKILL.md'), 'utf8')).toContain('做设计时先读')
  })

  it('交给助手的目录的上一层列不出来，开着的会话没在用的旧目录删掉', () => {
    const board = plugin('board', { 'skills/design/SKILL.md': skill('design', '做设计时先读') }, { skills: 'skills' })
    const root = scratch()
    const first = materializeSkills(root, readAgentSources([board]))
    expect(statSync(root).mode & 0o777).toBe(0o711)
    writeText(join(board.dir, 'skills/design/SKILL.md'), skill('design', '改过了'))
    materializeSkills(root, readAgentSources([board]))
    expect(existsSync(first?.pluginDir ?? '')).toBe(false)
  })

  it('认不了 skill 时的索引写名字、什么时候用和 SKILL.md 的路径', () => {
    expect(
      skillIndexText([{ name: 'design', description: '做设计时先读', file: '/x/design/SKILL.md' }], 'zh'),
    ).toContain('- design：做设计时先读 → /x/design/SKILL.md')
    expect(skillIndexText([], 'zh')).toBe('')
  })
})

describe('设置里看到的', () => {
  it('skill 一个一行：名字、一句话、去掉开头的全文和字数、删除的时间', () => {
    const board = plugin(
      'board',
      {
        'skills/design/SKILL.md': skill(
          'design',
          '做设计时先读',
          '正文',
          'metadata:\n  title: 做设计\n  summary: 画关键帧时读\n',
        ),
      },
      { skills: 'skills' },
    )
    const missing = plugin('cut', {}, { skills: 'skills' })
    const view = agentInstructionsView([], readAgentSources([board, missing]))
    expect(view.skills).toEqual([
      {
        plugin: 'board',
        source: '分镜',
        name: 'design',
        title: '做设计',
        summary: '画关键帧时读',
        text: '# design\n\n正文',
        chars: 12,
        problem: null,
        removedAt: null,
      },
    ])
    expect(view.problems).toEqual([
      { plugin: 'cut', source: '剪辑', problem: expect.stringContaining('skill 目录 skills 读取失败') },
    ])
  })

  it('会话开头的说明一个话题一行：工作台的在前，插件的照清单带来源和引擎，会话地址换成占位', () => {
    const board = plugin(
      'board',
      { 'a.md': '## 流程', 'b.md': '' },
      {
        agentGuide: [
          { file: 'a.md', title: '做片子的流程', summary: '常见的步骤', engines: ['remotion'] },
          { file: 'b.md' },
        ],
      },
    )
    const view = agentInstructionsView([], readAgentSources([board]))
    expect(view.opening.map((topic) => [topic.title, topic.source, topic.provider])).toEqual([
      ['定位和语言', null, null],
      ['读消息', null, null],
      ['做和停', null, null],
      ['回复里的链接', null, null],
      ['权限', null, 'codex'],
      ['使用 skill', null, null],
      ['做片子的流程', '分镜', null],
      ['话题', '分镜', null],
    ])
    expect(view.opening[2]?.text).toContain('普通对话末尾默认用一两句提议接下来可以做什么')
    expect(view.opening[3]?.text).toContain('当前对话是 /t/<对话 ID>')
    expect(view.opening[6]).toEqual({
      id: 'board/a.md',
      title: '做片子的流程',
      summary: '常见的步骤',
      source: '分镜',
      provider: null,
      engines: ['remotion'],
      text: '## 流程',
      chars: 5,
      problem: null,
    })
    expect(view.opening[7]?.problem).toBe('b.md 内容为空')
    expect(agentInstructionsView([], []).opening.map((topic) => topic.title)).toEqual([
      '定位和语言',
      '读消息',
      '做和停',
      '回复里的链接',
      '权限',
    ])
  })
})

describe('删掉的 skill', () => {
  function boardWithTwo() {
    return plugin(
      'board',
      {
        'a.md':
          '## 流程\n\n3. 做设计：先读 skill『做设计』（design）；做 design-extra 时另说\n4. 做样片：先读 animatic',
        'skills/design/SKILL.md': skill('design', '做设计时先读'),
        'skills/animatic/SKILL.md': skill('animatic', '做样片时先读'),
      },
      { agentGuide: [{ file: 'a.md' }], skills: 'skills' },
    )
  }

  it('按插件和名字记着；删了的不拷进交给助手的目录、不进索引', () => {
    const board = boardWithTwo()
    const removed = new Map([[skillKey('board', 'design'), 1000]])
    const sources = readAgentSources([board], removed)
    expect(sources[0]?.skills.map((each) => [each.name, each.removedAt])).toEqual([
      ['animatic', null],
      ['design', 1000],
    ])
    const skills = materializeSkills(scratch(), sources)
    expect(skills?.skills.map((each) => each.name)).toEqual(['animatic'])
    expect(existsSync(join(skills?.skillsRoot ?? '', 'design'))).toBe(false)
    expect(readAgentSources([board], new Map([[skillKey('cut', 'design'), 1]]))[0]?.skills[1]?.removedAt).toBeNull()
    const all = new Map([
      [skillKey('board', 'design'), 1],
      [skillKey('board', 'animatic'), 2],
    ])
    expect(materializeSkills(scratch(), readAgentSources([board], all))).toBeNull()
    const view = agentInstructionsView([], readAgentSources([board], removed))
    expect(view.skills.find((each) => each.name === 'design')?.removedAt).toBe(1000)
    expect(view.opening.find((topic) => topic.id === 'removed')?.text).toContain('负责人删掉了这几个 skill：design。')
    expect(view.opening.find((topic) => topic.id === 'board/a.md')?.text).toContain('（design（已删掉））')
  })

  it('流程和目录里点名它的地方写明已删掉，开头一句说不用找', () => {
    const removed = new Map([[skillKey('board', 'design'), 1]])
    const text = guideText(readAgentSources([boardWithTwo()], removed), null)
    expect(text).toContain('（design（已删掉））')
    expect(text).toContain('design-extra 时另说')
    expect(text).not.toContain('animatic（已删掉）')
    expect(text).toContain('负责人删掉了这几个 skill：design。')
    expect(guideText(readAgentSources([boardWithTwo()]), null)).not.toContain('已删掉')
  })

  it('库里记下的删掉重开以后照旧，装回来就删掉记录', () => {
    const db = openDatabase(':memory:')
    removeSkill(db, 'board', 'design', 5)
    removeSkill(db, 'board', 'design', 9)
    expect([...removedSkills(db)]).toEqual([['board/design', 5]])
    restoreSkill(db, 'board', 'design')
    expect(removedSkills(db).size).toBe(0)
  })
})
