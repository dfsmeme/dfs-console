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

const globalCommand = ['tsx', 'server/main.ts', '--port', '{port}', '--base', '{base}']
const global = { ...editor, scope: 'global', command: globalCommand }
const accepts = (patch: object) => PluginManifest.safeParse({ ...editor, ...patch }).success
const problemOf = (patch: object) => {
  const parsed = parsePluginManifest({ ...editor, ...patch })
  return parsed.ok ? null : parsed.problem
}

const part = { file: 'agent/flow.md', title: '做片子的流程', summary: '常见的步骤' }
const guide = (patch: object) => ({ agentGuide: [{ ...part, ...patch }] })
const stage = { id: 'rough', name: '拆粗分镜', summary: '照文案拆成粗分镜', order: 10 }
const stages = (patch: object) => ({ stages: [{ ...stage, ...patch }] })

const fields: [title: string, accepted: object[], rejected: object[]][] = [
  ['id', [], [{ id: 'Editor' }, { id: 'my_plugin' }]],
  ['名字和作用范围', [], [{ name: '  ' }, { scope: 'team' }]],
  [
    '启动命令：项目插件三个占位符都要有，不认识的不收',
    [{ command: ['node', '-e', 'setInterval(() => {}, 1000)', '{"a": 1}', '{repoDir}', '{port}', '{base}'] }],
    [
      { command: [] },
      { command: ['tsx', '', '{repoDir}', '{port}', '{base}'] },
      { command: ['tsx', 'main.ts', '{repoDir}', '{base}'] },
      { command: ['tsx', 'main.ts', '{repoDir}', '{port}'] },
      { command: ['tsx', 'main.ts', '{port}', '{base}'] },
      { command: ['tsx', '{repoDir}', '{port}', '{base}', '{home}'] },
    ],
  ],
  [
    '健康检查和视图的路径',
    [],
    [
      { health: '/api/health' },
      { health: 'http://127.0.0.1/api/health' },
      { health: '../api/health' },
      { view: 'a/../../b' },
      { view: 'a\\b' },
    ],
  ],
  [
    '给助手的工具（MCP）',
    [{ mcp: 'mcp' }, { mcp: 'tools/mcp' }],
    [{ mcp: '/mcp' }, { mcp: 'http://127.0.0.1:9/mcp' }, { mcp: '../mcp' }, { mcp: true }],
  ],
  [
    '隔离框取文件的路径（sandbox）是插件前缀下的一段',
    [{ sandbox: { path: 'sandbox/' } }],
    ['', '/', 'sandbox', '/sandbox/', 'a/b/', '../', 'a?b/'].map((path) => ({ sandbox: { path } })),
  ],
  [
    '撤销一轮里工具的改动（turnUndo）',
    [{ mcp: 'mcp', turnUndo: 'api/turn-undo' }],
    [{ mcp: 'mcp', turnUndo: '/api/turn-undo' }],
  ],
  ['入口', [{ sidebar: 'panel' }, { panel: false }], [{ sidebar: 'tab' }]],
  [
    '图标和一句说明',
    [{ icon: 'clapperboard', description: '预览和改时间线' }],
    [{ icon: 'Film' }, { icon: '../film' }, { description: ' ' }, { description: '字'.repeat(61) }],
  ],
  [
    '流程和目录：几段 .md 文件，路径相对清单，带名字和一句话，能限定引擎；开场白（flow）不挂在步骤上',
    [
      { agentGuide: [part, { ...part, file: 'agent/animatic.md', engines: ['hyperframes'] }] },
      guide({ flow: true }),
      guide({ stage: 'edit' }),
    ],
    [
      ...['/abs.md', '../up.md', 'a/../b.md', 'rules.txt'].map((file) => guide({ file })),
      guide({ engines: [] }),
      guide({ title: ' ' }),
      guide({ title: '名'.repeat(AGENT_TITLE_LIMIT + 1) }),
      guide({ summary: '句'.repeat(AGENT_SUMMARY_LIMIT + 1) }),
      { agentGuide: [{ file: 'a.md' }] },
      guide({ flow: false }),
      guide({ stage: 'Edit' }),
      guide({ flow: true, stage: 'edit' }),
    ],
  ],
  ['skill 目录', [{ skills: 'skills' }], [{ skills: '../skills' }]],
  [
    '环节：ID 不重复，不用风格用法的 overview、look',
    [
      stages({}),
      stages({ skill: 'storyboard-rough', engines: ['hyperframes'] }),
      stages({ guide: '条数多时先做样板' }),
      stages({ example: '把这篇文案拆成粗分镜' }),
      stages({ example: '句'.repeat(STAGE_EXAMPLE_LIMIT) }),
    ],
    [
      { stages: [stage, stage] },
      ...['look', 'overview', 'Rough'].map((id) => stages({ id })),
      stages({ order: 1.5 }),
      stages({ summary: '' }),
      stages({ skill: '拆粗分镜' }),
      stages({ guide: ' ' }),
      stages({ guide: '句'.repeat(81) }),
      stages({ engines: [] }),
      stages({ example: ' ' }),
      stages({ example: '句'.repeat(STAGE_EXAMPLE_LIMIT + 1) }),
    ],
  ],
]

describe('PluginManifest', () => {
  it('可选的字段不写时取默认值，其余当作没有；说明去掉两头的空格，以后才用的字段忽略', () => {
    const { view: _, ...withoutView } = editor
    const none = { agentGuide: [], stages: [], settings: [], windows: [], places: [] }
    const defaults = { ...editor, ...none, apiVersion: 1, view: '', panel: true }
    expect(PluginManifest.parse(withoutView)).toEqual(defaults)
    expect(PluginManifest.parse({ ...editor, contributes: { views: 1 } })).toEqual(defaults)
    expect(PluginManifest.parse({ ...editor, description: ' 预览 ' }).description).toBe('预览')
  })

  it.each(fields)('%s', (_, accepted, rejected) => {
    for (const patch of accepted) expect(PluginManifest.parse({ ...editor, ...patch })).toMatchObject(patch)
    for (const patch of rejected) expect(accepts(patch), JSON.stringify(patch)).toBe(false)
  })

  it('只给某类插件的字段写错地方时说明原因', () => {
    expect(problemOf({ turnUndo: 'api/turn-undo' })).toContain('只给提供工具（mcp）的插件')
    expect(problemOf({ sidebar: 'page' })).toContain('sidebar：跟着项目的插件不能从侧栏整页打开')
    expect(problemOf({ sidebar: 'panel', panel: false })).toContain('panel 不能是 false')
    expect(problemOf({ daily: 'api/daily' })).toContain('只给全局插件')
  })

  it('限定引擎的一段只在项目用这几种引擎时用', () => {
    const engines = { engines: ['hyperframes' as const] }
    expect(agentGuideApplies(engines, 'hyperframes')).toBe(true)
    expect(agentGuideApplies(engines, 'remotion')).toBe(false)
    expect(agentGuideApplies(engines, null)).toBe(false)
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

  it('视图的归属只用字母、数字、下划线和连字符', () => {
    for (const owner of ['thr_01J', 'new-k3x9']) expect(isViewOwner(owner)).toBe(true)
    for (const owner of ['', 'a/b', 'x'.repeat(65), 1]) expect(isViewOwner(owner)).toBe(false)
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
  it('启动命令只要 {port} 和 {base}，不能有 {repoDir}', () => {
    expect(PluginManifest.parse(global).scope).toBe('global')
    const filled = ['tsx', 'server/main.ts', '--port', '9', '--base', '/plugins/assets/']
    expect(fillCommand(globalCommand, { port: '9', base: '/plugins/assets/' })).toEqual(filled)
    expect(problemOf({ ...global, command: [...globalCommand, '{repoDir}'] })).toBe(
      'command：全局插件不跟着项目，启动命令不能有 {repoDir}',
    )
    expect(problemOf({ ...global, command: ['tsx', '{port}'] })).toBe('command：启动命令缺少 {base}')
  })

  it('能从侧栏整页打开、每天叫一次', () => {
    for (const patch of [{ sidebar: 'page' }, { sidebar: 'page', panel: false }, { daily: 'api/daily' }])
      expect(PluginManifest.parse({ ...global, ...patch })).toMatchObject(patch)
  })

  it('要用存储时写收存储配置的路径', () => {
    const storage = { path: 'api/storage' }
    expect(PluginManifest.parse({ ...global, storage }).storage).toEqual(storage)
    for (const bad of [{ path: '/api/storage' }, true]) expect(accepts({ ...global, storage: bad })).toBe(false)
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

  it('值里的花括号不会再被替换，不是占位符的花括号照原样留着', () => {
    const filled = fillCommand(['{repoDir}', '{port}'], { repoDir: '/tmp/{port}', port: '1', base: '/' })
    expect(filled).toEqual(['/tmp/{port}', '1'])
    const plain = ['setInterval(() => {}, 1000)', '{"a": 1}']
    expect(fillCommand(plain, { repoDir: 'r', port: '1', base: '/' })).toEqual(plain)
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
    expect(accepts(patch)).toBe(false)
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
    for (const patch of [
      { windows: [viewer, viewer] },
      { windows: [{ ...viewer, newTab: true }] },
      { panel: false, windows: [viewer] },
      { windows: [{ ...viewer, view: '/viewer' }] },
      { windows: [{ ...viewer, key: 'File' }] },
    ])
      expect(accepts(patch), JSON.stringify(patch)).toBe(false)
  })

  describe('窗口能开的工程文件', () => {
    const files = { extensions: ['mp4', 'wav', 'png'], dirs: ['remotion/public/', 'resources/'] }

    it('写在按窗口键开的窗口上，带进窗口的种类', () => {
      const manifest = PluginManifest.parse({ ...editor, windows: [{ ...viewer, files }] })
      expect(windowKinds(manifest)[1]?.files).toEqual(files)
    })

    it('没写窗口键、扩展名带点或大写、目录不以 / 结尾或往上走都算写错', () => {
      const { key: _key, ...keyless } = viewer
      expect(accepts({ windows: [{ ...keyless, files }] })).toBe(false)
      for (const bad of [
        { extensions: ['.mp4'] },
        { extensions: ['MP4'] },
        { extensions: [] },
        { extensions: ['mp4'], dirs: ['remotion/public'] },
        { extensions: ['mp4'], dirs: ['/abs/'] },
        { extensions: ['mp4'], dirs: ['../up/'] },
      ]) {
        expect(accepts({ windows: [{ ...viewer, files: bad }] })).toBe(false)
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
