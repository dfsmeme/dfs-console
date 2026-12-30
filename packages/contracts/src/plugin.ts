import { z } from 'zod'
import { CLIMB_RESULTS, ClimbDimension, ClimbSlug } from './climb.ts'
import { CONTRACTS_COPY } from './copy.ts'
import { ENGINES } from './engines.ts'
import { copyOf, EN_LENGTH_FACTOR, type Language, LocalizedText, localizedText, parseLanguage } from './i18n.ts'
import { checkSettingValue, SettingDeclaration, type SettingValue } from './settings.ts'
import { AgentSkillName, PLUGIN_STAGES_LIMIT, StageDeclaration, StageId } from './stages.ts'
import { ViewParams } from './view.ts'

export { AgentSkillName }

export const PLUGIN_TOKEN_ENV = 'DFS_PLUGIN_TOKEN'
export const PLUGIN_CACHE_DIR_ENV = 'DFS_PLUGIN_CACHE_DIR'
export const PLUGIN_DATA_DIR_ENV = 'DFS_PLUGIN_DATA_DIR'
export const PLUGIN_SETTINGS_ENV = 'DFS_PLUGIN_SETTINGS'
export const PLUGIN_HOST_URL_ENV = 'DFS_PLUGIN_HOST_URL'
export const PLUGIN_SETTINGS_LIMIT = 64
export const PLUGIN_TOKEN_HEADER = 'x-dfs-plugin-token'
export const PLUGIN_PROJECT_HEADER = 'x-dfs-project-id'
export const PLUGIN_DEVICE_HEADER = 'x-dfs-device-id'
export const AGENT_LANGUAGE_HEADER = 'x-dfs-agent-language'
export const SANDBOX_GRANT_HEADER = 'x-dfs-sandbox-grant'
export const PLUGIN_PROJECT_QUERY = 'project'
export const PLUGIN_OWNER_QUERY = 'owner'
export const PLUGIN_CARD_QUERY = 'card'
export const PLUGIN_MANIFEST_FILE = 'manifest.json'

export const PluginId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/)
  .brand<'PluginId'>()

export type PluginId = z.infer<typeof PluginId>

export const PLUGIN_SCOPES = ['project', 'global'] as const
export const PluginScope = z.enum(PLUGIN_SCOPES)
export type PluginScope = z.infer<typeof PluginScope>

export const PLUGIN_DESCRIPTION_LIMIT = 60
export const PluginIcon = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)

export const PLUGIN_WINDOWS_LIMIT = 8
export const WINDOW_SEPARATOR = '.'
export const WindowName = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)
const WindowKeyName = z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/)

export const SIDEBAR_ENTRIES = ['page', 'panel'] as const
export const SidebarEntry = z.enum(SIDEBAR_ENTRIES)
export type SidebarEntry = z.infer<typeof SidebarEntry>

export const ViewOwner = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

export function isViewOwner(value: unknown): value is string {
  return ViewOwner.safeParse(value).success
}

const PLACEHOLDERS = ['repoDir', 'port', 'base'] as const
type Placeholder = (typeof PLACEHOLDERS)[number]
const REQUIRED_PLACEHOLDERS: Record<PluginScope, readonly Placeholder[]> = {
  project: ['repoDir', 'port', 'base'],
  global: ['port', 'base'],
}
const PLACEHOLDER_PATTERN = /\{([A-Za-z][A-Za-z0-9]*)\}/g

function placeholdersIn(arg: string) {
  return [...arg.matchAll(PLACEHOLDER_PATTERN)].map((match) => match[1])
}

function isPlaceholder(name: string): name is Placeholder {
  return (PLACEHOLDERS as readonly string[]).includes(name)
}

const RelativeUrlPath = z
  .string()
  .refine((value) => !value.startsWith('/') && !value.includes('\\') && !/^[a-z][a-z0-9+.-]*:/i.test(value), {
    error: () => copyOf(CONTRACTS_COPY).manifest.relativeUrl,
  })
  .refine((value) => !value.split(/[/?#]/).includes('..'), { error: () => copyOf(CONTRACTS_COPY).manifest.noDotDot })

const Command = z
  .array(z.string().min(1))
  .min(1)
  .superRefine((args, ctx) => {
    for (const arg of args) {
      for (const name of placeholdersIn(arg)) {
        if (!isPlaceholder(name))
          ctx.addIssue({ code: 'custom', message: copyOf(CONTRACTS_COPY).manifest.unknownPlaceholder(name) })
      }
    }
  })

function commandIssues(scope: PluginScope, args: readonly string[]) {
  const used = new Set(args.flatMap(placeholdersIn))
  const copy = copyOf(CONTRACTS_COPY).manifest
  const issues = REQUIRED_PLACEHOLDERS[scope].filter((name) => !used.has(name)).map(copy.missingPlaceholder)
  if (scope === 'global' && used.has('repoDir')) issues.push(copy.globalRepoDir)
  return issues
}

function entryIssues(manifest: { scope: PluginScope; sidebar?: SidebarEntry; panel: boolean }) {
  if (manifest.sidebar === 'page' && manifest.scope === 'project') return [copyOf(CONTRACTS_COPY).manifest.projectPage]
  if (manifest.sidebar === 'panel' && !manifest.panel) return [copyOf(CONTRACTS_COPY).manifest.sidebarPanel]
  return []
}

export const WINDOW_FILE_EXTENSIONS_LIMIT = 64
export const WINDOW_FILE_DIRS_LIMIT = 16

const FileExtension = z.string().regex(/^[a-z0-9]{1,16}$/, { error: () => copyOf(CONTRACTS_COPY).manifest.extension })

const RepoDirPrefix = z
  .string()
  .regex(/^[^/\\][^\\]*\/$/, { error: () => copyOf(CONTRACTS_COPY).manifest.fileDir })
  .refine((value) => !value.split('/').includes('..'), { error: () => copyOf(CONTRACTS_COPY).manifest.dirDotDot })

export const WindowFiles = z.object({
  extensions: z.array(FileExtension).min(1).max(WINDOW_FILE_EXTENSIONS_LIMIT),
  dirs: z.array(RepoDirPrefix).min(1).max(WINDOW_FILE_DIRS_LIMIT).optional(),
})

export type WindowFiles = z.infer<typeof WindowFiles>

export const PluginWindow = z.object({
  id: WindowName,
  name: LocalizedText,
  icon: PluginIcon.optional(),
  view: RelativeUrlPath,
  key: WindowKeyName.optional(),
  newTab: z.boolean().optional(),
  files: WindowFiles.optional(),
})

export type PluginWindow = z.infer<typeof PluginWindow>

const PluginWindows = z
  .array(PluginWindow)
  .max(PLUGIN_WINDOWS_LIMIT)
  .superRefine((windows, ctx) => {
    const seen = new Set<string>()
    for (const [index, window] of windows.entries()) {
      if (seen.has(window.id))
        ctx.addIssue({
          code: 'custom',
          path: [index, 'id'],
          message: copyOf(CONTRACTS_COPY).manifest.windowRepeated(window.id),
        })
      seen.add(window.id)
      if (window.key && window.newTab)
        ctx.addIssue({
          code: 'custom',
          path: [index, 'newTab'],
          message: copyOf(CONTRACTS_COPY).manifest.keyedNewTab,
        })
      if (window.files && !window.key)
        ctx.addIssue({
          code: 'custom',
          path: [index, 'files'],
          message: copyOf(CONTRACTS_COPY).manifest.filesKey,
        })
    }
  })

const PluginSettingDeclarations = z
  .array(SettingDeclaration)
  .max(PLUGIN_SETTINGS_LIMIT)
  .superRefine((declarations, ctx) => {
    const seen = new Set<string>()
    for (const [index, declaration] of declarations.entries()) {
      if (seen.has(declaration.name)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'name'],
          message: copyOf(CONTRACTS_COPY).manifest.settingRepeated(declaration.name),
        })
      }
      seen.add(declaration.name)
    }
  })

const SETTINGS_FIELDS: readonly PropertyKey[] = ['settings', 'settingsPath']

const StorageUse = z.object({ path: RelativeUrlPath })

const MainWindow = z.object({ name: LocalizedText, icon: PluginIcon.optional() })

const EventsUse = z.object({ path: RelativeUrlPath, items: z.array(PluginId).default([]) })

export const AGENT_GUIDE_PARTS_LIMIT = 16
export const AGENT_GUIDE_PART_LIMIT = 2000
export const AGENT_SKILL_LIMIT = 20000
export const AGENT_SKILL_FILE = 'SKILL.md'
export const AGENT_SKILL_DESCRIPTION_LIMIT = 1024
export const AGENT_TITLE_LIMIT = 16
export const AGENT_SUMMARY_LIMIT = 40

const PluginPath = z
  .string()
  .regex(/^[A-Za-z0-9_-][A-Za-z0-9_./-]*$/, { error: () => copyOf(CONTRACTS_COPY).manifest.pluginPath })
  .refine((value) => !value.split('/').includes('..'), { error: () => copyOf(CONTRACTS_COPY).manifest.noDotDot })

export const AgentGuidePart = z.object({
  file: PluginPath.refine((value) => value.endsWith('.md'), { error: () => copyOf(CONTRACTS_COPY).manifest.guideFile }),
  title: localizedText(AGENT_TITLE_LIMIT),
  summary: localizedText(AGENT_SUMMARY_LIMIT),
  engines: z.array(z.enum(ENGINES)).min(1).optional(),
  flow: z.literal(true).optional(),
  stage: StageId.optional(),
})

export type AgentGuidePart = z.infer<typeof AgentGuidePart>

export const AGENT_ENGLISH_SUFFIX = '.en.md'

export function agentTextFile(file: string, language: Language) {
  return language === 'en' ? file.replace(/\.md$/, AGENT_ENGLISH_SUFFIX) : file
}

export function agentLanguageOf(header: string | null | undefined): Language {
  return parseLanguage(header) ?? 'zh'
}

export function agentTextLimit(limit: number, language: Language) {
  return language === 'en' ? limit * EN_LENGTH_FACTOR : limit
}

export function agentGuideApplies(part: Pick<AgentGuidePart, 'engines'>, engine: (typeof ENGINES)[number] | null) {
  return !part.engines || (engine !== null && part.engines.includes(engine))
}

export function stagesForEngine<T extends Pick<StageDeclaration, 'engines'>>(
  stages: readonly T[],
  engine: (typeof ENGINES)[number] | null,
) {
  return stages.filter((stage) => agentGuideApplies(stage, engine))
}

export const ClimbDeclaration = z.object({
  target: ClimbSlug,
  name: localizedText(16),
  dimensions: z
    .array(ClimbDimension)
    .min(1)
    .max(8)
    .refine((dimensions) => new Set(dimensions.map((dimension) => dimension.id)).size === dimensions.length, {
      error: () => copyOf(CONTRACTS_COPY).manifest.dimensionRepeated,
    }),
  result: z.enum(CLIMB_RESULTS).default('commit'),
  scopeHint: localizedText(60).optional(),
  scope: RelativeUrlPath,
  capture: RelativeUrlPath,
  window: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .optional(),
})

export type ClimbDeclaration = z.infer<typeof ClimbDeclaration>

export const PluginSandbox = z.object({
  path: z.string().regex(/^[a-z][a-z0-9-]{0,31}\/$/, { error: () => copyOf(CONTRACTS_COPY).manifest.sandboxPath }),
})

export const PROJECT_ITEM_KINDS_LIMIT = 8
export const PROJECT_ITEM_NAME_LIMIT = 8

export const ItemKindId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

export const ProjectItemKind = z.object({
  id: ItemKindId,
  name: localizedText(PROJECT_ITEM_NAME_LIMIT),
  icon: PluginIcon.optional(),
  key: WindowKeyName,
  params: ViewParams.optional(),
})

export type ProjectItemKind = z.infer<typeof ProjectItemKind>

const ProjectItemsUse = z.object({
  path: RelativeUrlPath,
  kinds: z
    .array(ProjectItemKind)
    .min(1)
    .max(PROJECT_ITEM_KINDS_LIMIT)
    .refine((kinds) => new Set(kinds.map((kind) => kind.id)).size === kinds.length, {
      error: () => copyOf(CONTRACTS_COPY).manifest.itemKindRepeated,
    }),
  uses: z
    .object({
      path: RelativeUrlPath,
      kinds: z.array(ItemKindId).min(1).max(PROJECT_ITEM_KINDS_LIMIT),
      projects: z.enum(['all', 'own']).default('all'),
    })
    .optional(),
})

export const VIEW_PLACES_LIMIT = 12

export const ViewPlace = z.object({
  key: WindowKeyName,
  with: z.array(WindowKeyName).max(4).default([]),
})

export type ViewPlace = z.infer<typeof ViewPlace>

const ViewPlaces = z
  .array(ViewPlace)
  .max(VIEW_PLACES_LIMIT)
  .refine((places) => new Set(places.map((place) => place.key)).size === places.length, {
    error: () => copyOf(CONTRACTS_COPY).manifest.placeRepeated,
  })

export const FILE_ACTIONS_LIMIT = 4
export const FILE_ACTION_NAME_LIMIT = 8

export const FileActionId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

export const FileAction = z.object({
  id: FileActionId,
  name: localizedText(FILE_ACTION_NAME_LIMIT),
  icon: PluginIcon.optional(),
  extensions: z.array(FileExtension).min(1).max(WINDOW_FILE_EXTENSIONS_LIMIT),
})

export type FileAction = z.infer<typeof FileAction>

export const WORKSPACE_SHORTCUTS_LIMIT = 8

export const WorkspaceShortcut = z.object({
  name: LocalizedText,
  icon: PluginIcon.optional(),
  order: z.number().int().nonnegative(),
  params: ViewParams.refine((params) => !(PLUGIN_PROJECT_QUERY in params) && !(PLUGIN_OWNER_QUERY in params), {
    error: () => copyOf(CONTRACTS_COPY).manifest.shortcutProject,
  }),
})

export type WorkspaceShortcut = z.infer<typeof WorkspaceShortcut>

const FileActionsUse = z.object({
  path: RelativeUrlPath,
  actions: z
    .array(FileAction)
    .min(1)
    .max(FILE_ACTIONS_LIMIT)
    .refine((actions) => new Set(actions.map((action) => action.id)).size === actions.length, {
      error: () => copyOf(CONTRACTS_COPY).manifest.fileActionRepeated,
    }),
})

export const PluginManifest = z
  .object({
    id: PluginId,
    name: LocalizedText,
    description: localizedText(PLUGIN_DESCRIPTION_LIMIT).optional(),
    icon: PluginIcon.optional(),
    scope: PluginScope,
    sidebar: SidebarEntry.optional(),
    workspace: z
      .object({
        order: z.number().int().nonnegative().optional(),
        library: LocalizedText.optional(),
        page: LocalizedText.optional(),
        content: z
          .object({
            name: LocalizedText,
            icon: PluginIcon.optional(),
            params: ViewParams.optional(),
            items: ItemKindId.optional(),
          })
          .optional(),
        pick: ViewParams.optional(),
        shortcuts: z
          .array(WorkspaceShortcut)
          .max(WORKSPACE_SHORTCUTS_LIMIT)
          .refine((shortcuts) => new Set(shortcuts.map((shortcut) => shortcut.order)).size === shortcuts.length, {
            error: () => copyOf(CONTRACTS_COPY).manifest.shortcutRepeated,
          })
          .optional(),
      })
      .optional(),
    panel: z.boolean().default(true),
    command: Command,
    apiVersion: z.number().int().positive().default(1),
    health: RelativeUrlPath,
    view: RelativeUrlPath.default(''),
    mainWindow: MainWindow.optional(),
    windows: PluginWindows.default([]),
    mcp: RelativeUrlPath.optional(),
    turnUndo: RelativeUrlPath.optional(),
    remoteRead: RelativeUrlPath.optional(),
    remoteRenders: RelativeUrlPath.optional(),
    projectDelete: RelativeUrlPath.optional(),
    work: RelativeUrlPath.optional(),
    daily: RelativeUrlPath.optional(),
    storage: StorageUse.optional(),
    events: EventsUse.optional(),
    items: ProjectItemsUse.optional(),
    places: ViewPlaces.default([]),
    fileActions: FileActionsUse.optional(),
    sandbox: PluginSandbox.optional(),
    settings: PluginSettingDeclarations.default([]),
    settingsPath: RelativeUrlPath.optional(),
    agentGuide: z.array(AgentGuidePart).max(AGENT_GUIDE_PARTS_LIMIT).default([]),
    skills: PluginPath.optional(),
    climb: ClimbDeclaration.optional(),
    stages: z
      .array(StageDeclaration)
      .max(PLUGIN_STAGES_LIMIT)
      .refine((stages) => new Set(stages.map((stage) => stage.id)).size === stages.length, {
        error: () => copyOf(CONTRACTS_COPY).manifest.stageRepeated,
      })
      .default([]),
  })
  .superRefine((manifest, ctx) => {
    for (const message of commandIssues(manifest.scope, manifest.command)) {
      ctx.addIssue({ code: 'custom', path: ['command'], message })
    }
    for (const message of entryIssues(manifest)) ctx.addIssue({ code: 'custom', path: ['sidebar'], message })
    if (manifest.daily !== undefined && manifest.scope !== 'global')
      ctx.addIssue({ code: 'custom', path: ['daily'], message: copyOf(CONTRACTS_COPY).manifest.dailyGlobal })
    if (manifest.turnUndo !== undefined && manifest.mcp === undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['turnUndo'],
        message: copyOf(CONTRACTS_COPY).manifest.turnUndo,
      })
    manifest.agentGuide.forEach((part, at) => {
      if (part.flow && part.stage)
        ctx.addIssue({
          code: 'custom',
          path: ['agentGuide', at, 'stage'],
          message: copyOf(CONTRACTS_COPY).manifest.flowStage,
        })
    })
    const contentItems = manifest.workspace?.content?.items
    if (contentItems && !manifest.items?.kinds.some((kind) => kind.id === contentItems))
      ctx.addIssue({
        code: 'custom',
        path: ['workspace', 'content', 'items'],
        message: copyOf(CONTRACTS_COPY).manifest.contentItems(contentItems),
      })
    if (manifest.workspace?.shortcuts && !manifest.panel)
      ctx.addIssue({
        code: 'custom',
        path: ['workspace', 'shortcuts'],
        message: copyOf(CONTRACTS_COPY).manifest.panelShortcuts,
      })
    if (manifest.items && !manifest.panel)
      ctx.addIssue({ code: 'custom', path: ['items'], message: copyOf(CONTRACTS_COPY).manifest.panelItems })
    if (manifest.places.length && !manifest.panel)
      ctx.addIssue({ code: 'custom', path: ['places'], message: copyOf(CONTRACTS_COPY).manifest.panelPlaces })
    if (manifest.climb?.window && !manifest.windows.some((window) => window.id === manifest.climb?.window))
      ctx.addIssue({
        code: 'custom',
        path: ['climb', 'window'],
        message: copyOf(CONTRACTS_COPY).manifest.climbWindow(manifest.climb.window),
      })
    if (!manifest.panel && manifest.windows.length)
      ctx.addIssue({
        code: 'custom',
        path: ['windows'],
        message: copyOf(CONTRACTS_COPY).manifest.panelWindows,
      })
    if (manifest.settingsPath || !manifest.settings.some((declaration) => declaration.applies === 'now')) return
    ctx.addIssue({
      code: 'custom',
      path: ['settingsPath'],
      message: copyOf(CONTRACTS_COPY).manifest.settingsPath,
    })
  })

export type PluginManifest = z.infer<typeof PluginManifest>

export interface WindowKind {
  id: string
  plugin: string
  name: LocalizedText
  icon: string | null
  view: string
  key: string | null
  newTab: boolean
  files: WindowFiles | null
}

export function windowId(pluginId: string, window: string | null = null) {
  return window ? `${pluginId}${WINDOW_SEPARATOR}${window}` : pluginId
}

export function windowPlugin(id: string) {
  const index = id.indexOf(WINDOW_SEPARATOR)
  return index < 0 ? id : id.slice(0, index)
}

export function windowKinds(manifest: PluginManifest): WindowKind[] {
  const main: WindowKind = {
    id: manifest.id,
    plugin: manifest.id,
    name: manifest.mainWindow?.name ?? manifest.name,
    icon: manifest.mainWindow?.icon ?? manifest.icon ?? null,
    view: manifest.view,
    key: null,
    newTab: manifest.panel,
    files: null,
  }
  if (!manifest.panel) return [main]
  return [
    main,
    ...manifest.windows.map((window) => ({
      id: windowId(manifest.id, window.id),
      plugin: manifest.id,
      name: window.name,
      icon: window.icon ?? manifest.icon ?? null,
      view: window.view,
      key: window.key ?? null,
      newTab: window.newTab ?? !window.key,
      files: window.files ?? null,
    })),
  ]
}

export function fileExtension(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null
}

export function windowOpensFile(
  files: { extensions: readonly string[]; dirs?: readonly string[] | null } | null,
  path: string,
) {
  if (!files || path.startsWith('/') || path.split('/').includes('..')) return false
  const extension = fileExtension(path)
  if (!extension || !files.extensions.includes(extension)) return false
  return !files.dirs || files.dirs.some((dir) => path.startsWith(dir))
}

interface Issue {
  path: PropertyKey[]
  message: string
}

function describeIssues(issues: readonly Issue[]) {
  const copy = copyOf(CONTRACTS_COPY)
  return issues
    .map((issue) => copy.issueLine(issue.path.map(String).join('.') || copy.manifestRoot, issue.message))
    .join(copy.issueJoin)
}

export type ParsedManifest =
  | { ok: true; manifest: PluginManifest; settingsProblem: string | null }
  | { ok: false; problem: string }

function isSettingsIssue(issue: Issue) {
  return SETTINGS_FIELDS.includes(issue.path[0] as PropertyKey)
}

export function parsePluginManifest(raw: unknown): ParsedManifest {
  const parsed = PluginManifest.safeParse(raw)
  if (parsed.success) return { ok: true, manifest: parsed.data, settingsProblem: null }
  const issues = parsed.error.issues
  if (!issues.every(isSettingsIssue))
    return { ok: false, problem: describeIssues(issues.filter((i) => !isSettingsIssue(i))) }
  const withoutSettings = PluginManifest.safeParse({ ...(raw as object), settings: [], settingsPath: undefined })
  if (!withoutSettings.success) return { ok: false, problem: describeIssues(withoutSettings.error.issues) }
  return { ok: true, manifest: withoutSettings.data, settingsProblem: describeIssues(issues) }
}

export type PluginSettingValues = Record<string, SettingValue>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function resolvePluginSettings(declarations: readonly SettingDeclaration[], raw: unknown): PluginSettingValues {
  const given = isRecord(raw) ? raw : {}
  const values: PluginSettingValues = {}
  for (const declaration of declarations) {
    const checked = Object.hasOwn(given, declaration.name)
      ? checkSettingValue(declaration.input, given[declaration.name])
      : null
    values[declaration.name] = checked?.ok ? checked.value : declaration.default
  }
  return values
}

export function readPluginSettings(
  declarations: readonly SettingDeclaration[],
  env: Record<string, string | undefined>,
): PluginSettingValues {
  const raw = env[PLUGIN_SETTINGS_ENV]
  if (!raw) return resolvePluginSettings(declarations, null)
  try {
    return resolvePluginSettings(declarations, JSON.parse(raw))
  } catch {
    return resolvePluginSettings(declarations, null)
  }
}

export type CommandValues = Record<Exclude<Placeholder, 'repoDir'>, string> & { repoDir?: string }

export function fillCommand(command: readonly string[], values: CommandValues) {
  return command.map((arg) =>
    arg.replace(PLACEHOLDER_PATTERN, (whole, name: string) => (isPlaceholder(name) ? (values[name] ?? whole) : whole)),
  )
}

export function pluginBase(projectId: string | null, pluginId: string) {
  return projectId === null ? `/plugins/${pluginId}/` : `/projects/${projectId}/plugins/${pluginId}/`
}

const PLUGIN_PATH = /^\/(?:projects\/([^/]+)\/)?plugins\/([^/]+)(\/.*)?$/

export function splitPluginPath(pathname: string) {
  const match = PLUGIN_PATH.exec(pathname)
  if (!match?.[2]) return null
  try {
    return {
      projectId: match[1] ? decodeURIComponent(match[1]) : null,
      pluginId: decodeURIComponent(match[2]),
      suffix: match[3] ?? '',
    }
  } catch {
    return null
  }
}

export function parsePluginBase(base: string) {
  const parsed = splitPluginPath(base)
  if (parsed?.suffix !== '/') return null
  return { projectId: parsed.projectId, pluginId: parsed.pluginId }
}
