import { describe, expect, it } from 'vitest'
import {
  AGENT_SUMMARY_LIMIT,
  AGENT_TITLE_LIMIT,
  agentGuideApplies,
  fileExtension,
  fillCommand,
  isViewOwner,
  PLUGIN_SETTINGS_ENV,
  PluginId,
  PluginManifest,
  parsePluginBase,
  parsePluginManifest,
  pluginBase,
  readPluginSettings,
  resolvePluginSettings,
  stagesForEngine,
  windowId,
  windowKinds,
  windowOpensFile,
  windowPlugin,
} from './plugin.ts'
import { SettingDeclaration } from './settings.ts'
import { STAGE_EXAMPLE_LIMIT } from './stages.ts'

const editor = {
  id: 'editor',
  name: '剪辑',
  scope: 'project',
  command: ['tsx', 'server/main.ts', '--repo', '{repoDir}', '--port', '{port}', '--base', '{base}'],
  health: 'api/health',
  view: '',
}

describe('PluginManifest', () => {
  it('接受剪辑插件的清单', () => {
    const parsed = PluginManifest.parse(editor)
    expect(parsed.id).toBe('editor')
    expect(parsed.command).toEqual(editor.command)
  })

  it('流程和目录可选：几段 .md 文件，路径相对清单，带名字和一句话，能限定引擎；skill 目录可选', () => {
    expect(PluginManifest.parse(editor).agentGuide).toEqual([])
    expect(PluginManifest.parse(editor).skills).toBeUndefined()
    const named = { title: '做片子的流程', summary: '常见的步骤' }
    const parts = [
      { file: 'agent/flow.md', ...named },
      { file: 'agent/animatic.md', ...named, engines: ['hyperframes'] },
    ]
    const parsed = PluginManifest.parse({ ...editor, agentGuide: parts, skills: 'skills' })
    expect(parsed.agentGuide).toEqual(parts)
    expect(parsed.skills).toBe('skills')
    const accepts = (part: Record<string, unknown>) =>
      PluginManifest.safeParse({ ...editor, agentGuide: [{ file: 'a.md', ...named, ...part }] }).success
    for (const file of ['/abs.md', '../up.md', 'a/../b.md', 'rules.txt']) expect(accepts({ file })).toBe(false)
    expect(accepts({ engines: [] })).toBe(false)
    expect(accepts({ title: ' ' })).toBe(false)
    expect(accepts({ title: '名'.repeat(AGENT_TITLE_LIMIT + 1) })).toBe(false)
    expect(accepts({ summary: '句'.repeat(AGENT_SUMMARY_LIMIT + 1) })).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, agentGuide: [{ file: 'a.md' }] }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, skills: '../skills' }).success).toBe(false)
  })

  it('流程和目录的一段能标成流程的开场白，或标所属的步骤；开场白不挂在步骤上', () => {
    const named = { title: '做片子的流程', summary: '常见的步骤' }
    const parse = (part: Record<string, unknown>) =>
      PluginManifest.safeParse({ ...editor, agentGuide: [{ file: 'a.md', ...named, ...part }] })
    expect(parse({ flow: true }).data?.agentGuide[0]?.flow).toBe(true)
    expect(parse({ stage: 'edit' }).data?.agentGuide[0]?.stage).toBe('edit')
    expect(parse({ flow: false }).success).toBe(false)
    expect(parse({ stage: 'Edit' }).success).toBe(false)
    expect(parse({ flow: true, stage: 'edit' }).success).toBe(false)
  })

  it('环节可选：ID、名字、一句话和先后，ID 不重复，不用风格用法的 overview、look', () => {
    expect(PluginManifest.parse(editor).stages).toEqual([])
    const stage = { id: 'rough', name: '拆粗分镜', summary: '照文案拆成粗分镜', order: 10 }
    expect(PluginManifest.parse({ ...editor, stages: [stage] }).stages).toEqual([stage])
    const accepts = (stages: unknown[]) => PluginManifest.safeParse({ ...editor, stages }).success
    expect(accepts([stage, stage])).toBe(false)
    expect(accepts([{ ...stage, id: 'look' }])).toBe(false)
    expect(accepts([{ ...stage, id: 'overview' }])).toBe(false)
    expect(accepts([{ ...stage, id: 'Rough' }])).toBe(false)
    expect(accepts([{ ...stage, order: 1.5 }])).toBe(false)
    expect(accepts([{ ...stage, summary: '' }])).toBe(false)
    expect(accepts([{ ...stage, skill: 'storyboard-rough', engines: ['hyperframes'] }])).toBe(true)
    expect(accepts([{ ...stage, skill: '拆粗分镜' }])).toBe(false)
    expect(accepts([{ ...stage, guide: '条数多时先做样板' }])).toBe(true)
    expect(accepts([{ ...stage, guide: ' ' }])).toBe(false)
    expect(accepts([{ ...stage, guide: '句'.repeat(81) }])).toBe(false)
    expect(accepts([{ ...stage, engines: [] }])).toBe(false)
    expect(accepts([{ ...stage, example: '把这篇文案拆成粗分镜' }])).toBe(true)
    expect(accepts([{ ...stage, example: ' ' }])).toBe(false)
    expect(accepts([{ ...stage, example: '句'.repeat(STAGE_EXAMPLE_LIMIT) }])).toBe(true)
    expect(accepts([{ ...stage, example: '句'.repeat(STAGE_EXAMPLE_LIMIT + 1) }])).toBe(false)
  })

  it('限定引擎的一段只在项目用这几种引擎时用', () => {
    const part = { engines: ['hyperframes' as const] }
    expect(agentGuideApplies(part, 'hyperframes')).toBe(true)
    expect(agentGuideApplies(part, 'remotion')).toBe(false)
    expect(agentGuideApplies(part, null)).toBe(false)
    expect(agentGuideApplies({}, null)).toBe(true)
  })

  it('环节按项目的引擎挑：没写引擎的都留，写了的只在对得上时留，次序不变', () => {
    const stages = [
      { id: 'rough' },
      { id: 'animatic', engines: ['hyperframes' as const, 'remotion' as const] },
      { id: 'only-remotion', engines: ['remotion' as const] },
    ]
    expect(stagesForEngine(stages, 'hyperframes').map((stage) => stage.id)).toEqual(['rough', 'animatic'])
    expect(stagesForEngine(stages, null).map((stage) => stage.id)).toEqual(['rough'])
  })

  it('视图路径默认是插件前缀本身', () => {
    const { view: _, ...withoutView } = editor
    expect(PluginManifest.parse(withoutView).view).toBe('')
  })

  it('参数里不是占位符的花括号照原样留着', () => {
    const command = ['node', '-e', 'setInterval(() => {}, 1000)', '{"a": 1}', '{repoDir}', '{port}', '{base}']
    expect(PluginManifest.safeParse({ ...editor, command }).success).toBe(true)
    expect(fillCommand(command, { repoDir: 'r', port: '1', base: '/' }).slice(2, 4)).toEqual([
      'setInterval(() => {}, 1000)',
      '{"a": 1}',
    ])
  })

  it('给助手的工具（MCP）是可选的，规则和健康检查路径一样', () => {
    expect(PluginManifest.parse(editor).mcp).toBeUndefined()
    expect(PluginManifest.parse({ ...editor, mcp: 'mcp' }).mcp).toBe('mcp')
    expect(PluginManifest.parse({ ...editor, mcp: 'tools/mcp' }).mcp).toBe('tools/mcp')
  })

  it('隔离框取文件的路径（sandbox）可选，是插件前缀下的一段', () => {
    expect(PluginManifest.parse(editor).sandbox).toBeUndefined()
    expect(PluginManifest.parse({ ...editor, sandbox: { path: 'sandbox/' } }).sandbox).toEqual({ path: 'sandbox/' })
    for (const path of ['', '/', 'sandbox', '/sandbox/', 'a/b/', '../', 'a?b/'])
      expect(PluginManifest.safeParse({ ...editor, sandbox: { path } }).success).toBe(false)
  })

  it('撤销一轮里工具的改动（turnUndo）可选，只给提供工具的插件', () => {
    expect(PluginManifest.parse(editor).turnUndo).toBeUndefined()
    expect(PluginManifest.parse({ ...editor, mcp: 'mcp', turnUndo: 'api/turn-undo' }).turnUndo).toBe('api/turn-undo')
    const without = PluginManifest.safeParse({ ...editor, turnUndo: 'api/turn-undo' })
    expect(without.success).toBe(false)
    expect(without.error?.issues[0]?.message).toContain('只给提供工具（mcp）的插件')
    expect(PluginManifest.safeParse({ ...editor, mcp: 'mcp', turnUndo: '/api/turn-undo' }).success).toBe(false)
  })

  it('入口：侧栏不写就没有，工作面板不写就能开', () => {
    const parsed = PluginManifest.parse(editor)
    expect(parsed.sidebar).toBeUndefined()
    expect(parsed.panel).toBe(true)
    expect(PluginManifest.parse({ ...editor, sidebar: 'panel' }).sidebar).toBe('panel')
    expect(PluginManifest.parse({ ...editor, panel: false }).panel).toBe(false)
  })

  it('入口：整页只给全局插件，侧栏进工作面板的不能关掉工作面板', () => {
    const global = {
      ...editor,
      scope: 'global',
      command: ['tsx', 'server/main.ts', '--port', '{port}', '--base', '{base}'],
    }
    expect(PluginManifest.parse({ ...global, sidebar: 'page' }).sidebar).toBe('page')
    expect(PluginManifest.parse({ ...global, sidebar: 'page', panel: false }).panel).toBe(false)
    const page = parsePluginManifest({ ...editor, sidebar: 'page' })
    expect(page.ok).toBe(false)
    expect(page.ok ? '' : page.problem).toContain('sidebar：跟着项目的插件不能从侧栏整页打开')
    const panel = parsePluginManifest({ ...editor, sidebar: 'panel', panel: false })
    expect(panel.ok ? '' : panel.problem).toContain('panel 不能是 false')
    expect(PluginManifest.safeParse({ ...editor, sidebar: 'tab' }).success).toBe(false)
  })

  it('每天叫一次只给全局插件', () => {
    const command = ['tsx', 'server/main.ts', '--port', '{port}', '--base', '{base}']
    const global = { ...editor, scope: 'global', command, daily: 'api/daily' }
    expect(PluginManifest.parse(global).daily).toBe('api/daily')
    const own = parsePluginManifest({ ...editor, daily: 'api/daily' })
    expect(own.ok ? '' : own.problem).toContain('只给全局插件')
  })

  it('视图的归属只用字母、数字、下划线和连字符', () => {
    expect(isViewOwner('thr_01J')).toBe(true)
    expect(isViewOwner('new-k3x9')).toBe(true)
    expect(isViewOwner('')).toBe(false)
    expect(isViewOwner('a/b')).toBe(false)
    expect(isViewOwner('x'.repeat(65))).toBe(false)
    expect(isViewOwner(1)).toBe(false)
  })

  it('忽略以后才用的字段', () => {
    expect(PluginManifest.safeParse({ ...editor, contributes: { views: 1 } }).success).toBe(true)
  })

  it('图标和一句说明是可选的，给工作面板的标签和新标签页用', () => {
    expect(PluginManifest.parse(editor).icon).toBeUndefined()
    const parsed = PluginManifest.parse({ ...editor, icon: 'clapperboard', description: ' 预览和改时间线 ' })
    expect(parsed).toMatchObject({ icon: 'clapperboard', description: '预览和改时间线' })
  })

  it.each([
    ['id 大写', { id: 'Editor' }],
    ['id 带下划线', { id: 'my_plugin' }],
    ['名字为空', { name: '  ' }],
    ['作用范围不认识', { scope: 'team' }],
    ['命令为空', { command: [] }],
    ['命令有空参数', { command: ['tsx', '', '{repoDir}', '{port}', '{base}'] }],
    ['缺少 {port}', { command: ['tsx', 'main.ts', '{repoDir}', '{base}'] }],
    ['缺少 {base}', { command: ['tsx', 'main.ts', '{repoDir}', '{port}'] }],
    ['缺少 {repoDir}', { command: ['tsx', 'main.ts', '{port}', '{base}'] }],
    ['不认识的占位符', { command: ['tsx', '{repoDir}', '{port}', '{base}', '{home}'] }],
    ['健康检查路径以 / 开头', { health: '/api/health' }],
    ['健康检查路径带协议', { health: 'http://127.0.0.1/api/health' }],
    ['健康检查路径含 ..', { health: '../api/health' }],
    ['视图路径含 ..', { view: 'a/../../b' }],
    ['视图路径带反斜杠', { view: 'a\\b' }],
    ['工具路径以 / 开头', { mcp: '/mcp' }],
    ['工具路径带协议', { mcp: 'http://127.0.0.1:9/mcp' }],
    ['工具路径含 ..', { mcp: '../mcp' }],
    ['工具路径不是字符串', { mcp: true }],
    ['图标名带大写', { icon: 'Film' }],
    ['图标名带路径', { icon: '../film' }],
    ['说明为空', { description: ' ' }],
    ['说明超过 60 个字', { description: '字'.repeat(61) }],
  ])('拒绝%s', (_, patch) => {
    expect(PluginManifest.safeParse({ ...editor, ...patch }).success).toBe(false)
  })
})

describe('创作流程的入口', () => {
  const lead = { name: { zh: '线索', en: 'Leads' }, order: 1, params: { section: 'leads' } }
  const parse = (shortcuts: unknown, rest: Record<string, unknown> = {}) =>
    parsePluginManifest({ ...editor, ...rest, workspace: { shortcuts } })

  it('可选的一组，带双语名字、先后和打开哪一处，图标可以不写', () => {
    const icon = { ...lead, icon: 'sparkles', order: 2 }
    const parsed = parse([lead, icon])
    expect(parsed.ok && parsed.manifest.workspace?.shortcuts).toEqual([lead, icon])
    expect(PluginManifest.parse(editor).workspace).toBeUndefined()
    expect(parse([{ ...lead, params: undefined }]).ok).toBe(false)
    expect(parse([{ ...lead, order: -1 }]).ok).toBe(false)
  })

  it('顺序不重复，不自带项目，不能开窗口的插件不能写', () => {
    expect(parse([lead, { ...lead, params: { section: 'topics' } }])).toMatchObject({ ok: false })
    for (const key of ['project', 'owner'])
      expect(parse([{ ...lead, params: { [key]: 'prj_1' } }])).toMatchObject({ ok: false })
    expect(parse([lead], { panel: false })).toMatchObject({ ok: false })
  })
})

describe('全局插件', () => {
  const assets = {
    id: 'assets',
    name: '素材',
    scope: 'global',
    command: ['tsx', 'server/main.ts', '--port', '{port}', '--base', '{base}'],
    health: 'api/health',
  }

  it('启动命令只要 {port} 和 {base}', () => {
    expect(PluginManifest.parse(assets).scope).toBe('global')
    expect(fillCommand(assets.command, { port: '9', base: '/plugins/assets/' })).toEqual([
      'tsx',
      'server/main.ts',
      '--port',
      '9',
      '--base',
      '/plugins/assets/',
    ])
  })

  it('不能有 {repoDir}，也不能缺 {port}、{base}', () => {
    const withRepo = parsePluginManifest({ ...assets, command: [...assets.command, '{repoDir}'] })
    expect(withRepo).toEqual({ ok: false, problem: 'command：全局插件不跟着项目，启动命令不能有 {repoDir}' })
    expect(parsePluginManifest({ ...assets, command: ['tsx', '{port}'] })).toEqual({
      ok: false,
      problem: 'command：启动命令缺少 {base}',
    })
  })

  it('要用存储时写收存储配置的路径', () => {
    expect(PluginManifest.parse({ ...assets, storage: { path: 'api/storage' } }).storage).toEqual({
      path: 'api/storage',
    })
    expect(PluginManifest.safeParse({ ...assets, storage: { path: '/api/storage' } }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...assets, storage: true }).success).toBe(false)
  })
})

describe('PluginId', () => {
  it('品牌类型只接受小写字母开头的短名', () => {
    expect(PluginId.safeParse('editor').success).toBe(true)
    expect(PluginId.safeParse('a'.repeat(33)).success).toBe(false)
    expect(PluginId.safeParse('1editor').success).toBe(false)
  })
})

describe('fillCommand', () => {
  it('替换参数里的占位符，不经过 shell', () => {
    const filled = fillCommand(['tsx', '--repo={repoDir}', '{port}', '{base}'], {
      repoDir: '/home/me/My Videos/003 test',
      port: '41234',
      base: '/projects/prj_x/plugins/editor/',
    })
    expect(filled).toEqual(['tsx', '--repo=/home/me/My Videos/003 test', '41234', '/projects/prj_x/plugins/editor/'])
  })

  it('值里的花括号不会再被替换', () => {
    const filled = fillCommand(['{repoDir}', '{port}'], { repoDir: '/tmp/{port}', port: '1', base: '/' })
    expect(filled).toEqual(['/tmp/{port}', '1'])
  })
})

describe('pluginBase', () => {
  it.each([
    [null, 'assets', '/plugins/assets/'],
    ['prj_x', 'editor', '/projects/prj_x/plugins/editor/'],
  ] as const)('为 %s 的 %s 生成可还原的挂载前缀', (projectId, pluginId, base) => {
    expect(pluginBase(projectId, pluginId)).toBe(base)
    expect(parsePluginBase(base)).toEqual({ projectId, pluginId })
    expect(parsePluginBase(base.slice(0, -1))).toBeNull()
    expect(parsePluginBase(`${base}static/`)).toBeNull()
  })

  it('根目录和编码损坏的前缀无效', () => {
    expect(parsePluginBase('/')).toBeNull()
    expect(parsePluginBase('/projects/%XX/plugins/editor/')).toBeNull()
  })
})

const width = {
  name: 'proxyWidth',
  label: '代理的宽度',
  input: { type: 'number', min: 320, max: 3840, step: 2, unit: 'px' },
  default: 1280,
}
const source = {
  name: 'previewSource',
  label: '打开时看',
  input: {
    type: 'enum',
    options: [
      { value: 'proxy', label: '代理' },
      { value: 'original', label: '原片' },
    ],
  },
  default: 'proxy',
  applies: 'restart',
}

describe('清单里的设置', () => {
  it('声明可选，默认没有；马上生效的项要有收设置的路径', () => {
    expect(PluginManifest.parse(editor).settings).toEqual([])
    const parsed = PluginManifest.parse({ ...editor, settings: [width, source], settingsPath: 'api/settings' })
    expect(parsed.settings.map((declaration) => [declaration.name, declaration.applies])).toEqual([
      ['proxyWidth', 'now'],
      ['previewSource', 'restart'],
    ])
    expect(parsed.settingsPath).toBe('api/settings')
    expect(PluginManifest.safeParse({ ...editor, settings: [source] }).success).toBe(true)
  })

  it.each([
    ['马上生效却没有路径', { settings: [width] }],
    ['名字重复', { settings: [width, { ...width, label: '再来一次' }], settingsPath: 'api/settings' }],
    ['默认值超出范围', { settings: [{ ...width, default: 100 }], settingsPath: 'api/settings' }],
    ['不认识的输入', { settings: [{ ...width, input: { type: 'color' } }], settingsPath: 'api/settings' }],
    ['路径以 / 开头', { settings: [width], settingsPath: '/api/settings' }],
    ['不是数组', { settings: { proxyWidth: width } }],
  ])('拒绝设置%s', (_, patch) => {
    expect(PluginManifest.safeParse({ ...editor, ...patch }).success).toBe(false)
  })
})

describe('parsePluginManifest', () => {
  it('清单没问题时没有设置的问题', () => {
    const parsed = parsePluginManifest({ ...editor, settings: [width], settingsPath: 'api/settings' })
    expect(parsed).toMatchObject({ ok: true, settingsProblem: null })
  })

  it('只有设置写错时插件照常加载，设置当作没有，写明哪里错', () => {
    const parsed = parsePluginManifest({ ...editor, settings: [{ ...width, default: 100 }, width] })
    if (!parsed.ok) throw new Error(parsed.problem)
    expect(parsed.manifest.id).toBe('editor')
    expect(parsed.manifest.settings).toEqual([])
    expect(parsed.manifest.settingsPath).toBeUndefined()
    expect(parsed.settingsProblem).toContain('settings.0.default')
    expect(parsed.settingsProblem).toContain('设置的名字 proxyWidth 重复')
  })

  it('缺了收设置的路径也算设置的问题', () => {
    const parsed = parsePluginManifest({ ...editor, settings: [width] })
    expect(parsed).toMatchObject({ ok: true, settingsProblem: expect.stringContaining('settingsPath') })
  })

  it('别的字段写错时整个清单不能用，只报别的字段', () => {
    const parsed = parsePluginManifest({ ...editor, health: '/api/health', settings: 'oops' })
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.problem).toContain('health')
    expect(parsed.problem).not.toContain('settings')
    expect(parsePluginManifest(null).ok).toBe(false)
  })
})

describe('resolvePluginSettings', () => {
  const declarations = [SettingDeclaration.parse(width), SettingDeclaration.parse(source)]

  it('逐项按声明校验，缺的、不合格的用默认值，多余的丢掉', () => {
    expect(resolvePluginSettings(declarations, { proxyWidth: 1920, previewSource: 'original', other: 1 })).toEqual({
      proxyWidth: 1920,
      previewSource: 'original',
    })
    expect(resolvePluginSettings(declarations, { proxyWidth: 1921, previewSource: 'hd' })).toEqual({
      proxyWidth: 1280,
      previewSource: 'proxy',
    })
    expect(resolvePluginSettings(declarations, [1920])).toEqual({ proxyWidth: 1280, previewSource: 'proxy' })
  })

  it('不认原型上的属性', () => {
    const inherited = SettingDeclaration.parse({ ...width, name: 'toString' })
    expect(resolvePluginSettings([inherited], {})).toEqual({ toString: 1280 })
  })
})

describe('readPluginSettings', () => {
  const declarations = [SettingDeclaration.parse(width)]

  it('从环境变量的 JSON 取值', () => {
    expect(readPluginSettings(declarations, { [PLUGIN_SETTINGS_ENV]: '{"proxyWidth":640}' })).toEqual({
      proxyWidth: 640,
    })
  })

  it('单独运行没有环境变量、或 JSON 坏了时用默认值', () => {
    expect(readPluginSettings(declarations, {})).toEqual({ proxyWidth: 1280 })
    expect(readPluginSettings(declarations, { [PLUGIN_SETTINGS_ENV]: '{' })).toEqual({ proxyWidth: 1280 })
  })
})

describe('窗口的种类', () => {
  const viewer = { id: 'viewer', name: '查看文件', icon: 'file-search', view: 'viewer', key: 'file' }

  it('没写 windows 的清单只有一种窗口：插件的主视图，ID 就是插件 ID', () => {
    expect(windowKinds(PluginManifest.parse({ ...editor, icon: 'clapperboard' }))).toEqual([
      {
        id: 'editor',
        plugin: 'editor',
        name: '剪辑',
        icon: 'clapperboard',
        view: '',
        key: null,
        newTab: true,
        files: null,
      },
    ])
  })

  it('另外声明的窗口 ID 是 <插件>.<窗口>；按参数开的默认不进新标签页，图标默认用插件的', () => {
    const manifest = PluginManifest.parse({
      ...editor,
      icon: 'clapperboard',
      windows: [viewer, { id: 'overview', name: '总览', view: 'overview' }],
    })
    const [, file, overview] = windowKinds(manifest)
    expect(file).toEqual({
      id: 'editor.viewer',
      plugin: 'editor',
      name: '查看文件',
      icon: 'file-search',
      view: 'viewer',
      key: 'file',
      newTab: false,
      files: null,
    })
    expect(overview).toMatchObject({ id: 'editor.overview', icon: 'clapperboard', key: null, newTab: true })
    expect(windowPlugin('editor.viewer')).toBe('editor')
    expect(windowPlugin('editor')).toBe('editor')
    expect(windowId('editor', 'viewer')).toBe('editor.viewer')
    expect(windowId('editor')).toBe('editor')
  })

  it('窗口重复、按参数开的放进新标签页、关掉工作面板还写窗口都算写错', () => {
    expect(PluginManifest.safeParse({ ...editor, windows: [viewer, viewer] }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, windows: [{ ...viewer, newTab: true }] }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, panel: false, windows: [viewer] }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, windows: [{ ...viewer, view: '/viewer' }] }).success).toBe(false)
    expect(PluginManifest.safeParse({ ...editor, windows: [{ ...viewer, key: 'File' }] }).success).toBe(false)
  })

  describe('窗口能开的工程文件', () => {
    const files = { extensions: ['mp4', 'wav', 'png'], dirs: ['remotion/public/', 'resources/'] }

    it('写在按窗口键开的窗口上，带进窗口的种类', () => {
      const manifest = PluginManifest.parse({ ...editor, windows: [{ ...viewer, files }] })
      expect(windowKinds(manifest)[1]?.files).toEqual(files)
    })

    it('没写窗口键、扩展名带点或大写、目录不以 / 结尾或往上走都算写错', () => {
      const { key: _key, ...keyless } = viewer
      expect(PluginManifest.safeParse({ ...editor, windows: [{ ...keyless, files }] }).success).toBe(false)
      for (const bad of [
        { extensions: ['.mp4'] },
        { extensions: ['MP4'] },
        { extensions: [] },
        { extensions: ['mp4'], dirs: ['remotion/public'] },
        { extensions: ['mp4'], dirs: ['/abs/'] },
        { extensions: ['mp4'], dirs: ['../up/'] },
      ]) {
        expect(PluginManifest.safeParse({ ...editor, windows: [{ ...viewer, files: bad }] }).success).toBe(false)
      }
    })

    it('按扩展名（不分大小写）和目录认工程里的文件', () => {
      expect(windowOpensFile(files, 'remotion/public/example/clip.MP4')).toBe(true)
      expect(windowOpensFile(files, 'resources/rec/原始录屏.mp4')).toBe(true)
      expect(windowOpensFile(files, 'remotion/src/chapters/example.tsx')).toBe(false)
      expect(windowOpensFile(files, 'remotion/src/logo.png')).toBe(false)
      expect(windowOpensFile(files, 'remotion/public/no-extension')).toBe(false)
      expect(windowOpensFile(files, '/home/me/clip.mp4')).toBe(false)
      expect(windowOpensFile(files, 'remotion/public/../../x.mp4')).toBe(false)
      expect(windowOpensFile({ extensions: ['mp4'] }, 'anywhere/clip.mp4')).toBe(true)
      expect(windowOpensFile(null, 'remotion/public/clip.mp4')).toBe(false)
      expect(fileExtension('remotion/public/.hidden')).toBeNull()
    })
  })
})
