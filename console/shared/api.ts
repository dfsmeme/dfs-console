import type {
  CardPreview,
  CitationSource,
  Engine,
  FileAction,
  HostPlatform,
  Language,
  LocalizedText,
  MessageDelivery,
  MigrationProgress,
  PickInfo,
  PluginManifest,
  SettingApplies,
  SettingInput,
  SettingValue,
  ViewLinkTarget,
} from '@dfs/contracts'
import { REMOTE_REF_PREFIX, remoteRef } from '@dfs/contracts'
import { AGENT_TOOLS, type IdleReason, type ToolChecks, type UpdateState } from '@dfs/contracts/desktop'
import type { BuildInfo } from './build.ts'

export type { MessageDelivery, PickInfo, SettingApplies, SettingInput, SettingValue, UpdateState }

export interface ProjectSummary {
  id: string
  name: string
  title: string | null
  dir: string
  openedAt: number | null
  problem: string | null
  remote?: RemoteProjectRef
}

export const REMOTE_PROJECT_PREFIX = REMOTE_REF_PREFIX

export function remoteProjectId(peerId: string, projectId: string) {
  return remoteRef(peerId, projectId)
}

export interface RemoteProjectRef {
  generation?: number
  closedThreads?: string[]
  fingerprint?: string
  machine: string
  status: RemoteProjectStatus
  scopes: RemoteScope[]
}

export interface ProjectList {
  projects: ProjectSummary[]
  home: string
  newProjectsDir: string
}

export interface ProjectDetail {
  id: string
  name: string
  dir: string
}

export interface ThreadExample {
  stage: string
  plugin: string
  icon: string | null
  name: LocalizedText
  text: LocalizedText
}

export interface SessionInfo {
  device: { id: string; name: string }
  host: { name: string; version?: string }
}

export type PairResponse =
  | { ok: true; device: { id: string; name: string } }
  | { ok: false; reason: 'unknown' | 'used' | 'expired'; error: string }

export type AddProjectResponse = { ok: true; id: string; name: string; existed: boolean } | { ok: false; error: string }

export interface BrowseEntry {
  name: string
  path: string
  video: boolean
  home: boolean
}

export type BrowseResponse =
  | {
      ok: true
      platform: HostPlatform
      dir: string
      video: boolean
      home: boolean
      entries: BrowseEntry[]
      truncated: boolean
    }
  | { ok: false; error: string }

export type DirectoryPurpose = 'storage' | 'projects' | 'config' | 'project' | 'read' | 'write'

export type BrowsePlaceKind = 'home' | 'desktop' | 'documents' | 'videos' | 'drive'

export interface BrowsePlace {
  kind: BrowsePlaceKind
  path: string
}

export interface BrowsePlacesResponse {
  platform: HostPlatform
  home: string
  places: BrowsePlace[]
  native: boolean
}

export interface DirectoryCheckNote {
  tone: 'ok' | 'info' | 'warning' | 'error'
  text: string
}

export type DirectoryCheckResponse =
  | { ok: true; path: string; exists: boolean; usable: boolean; notes: DirectoryCheckNote[] }
  | { ok: false; error: string }

export type MakeDirectoryResponse = { ok: true; path: string } | { ok: false; error: string }

export type NativePickResponse = { ok: true; path: string | null } | { ok: false; error: string }

export interface NewProjectInfo {
  dir: string
  problem: string | null
  problemInSettings: boolean
}

export interface CreateProjectBody {
  dir?: string
  slug: string
  title?: string
}

export interface RetryCreationBody {
  dir?: string
  name: string
  id: string
  recover?: boolean
}

export type CreationStep = 'files' | 'git' | 'commit'

export interface CreationProgress {
  name: string
  step: CreationStep
}

export type CreateProjectResponse =
  | { ok: true; id: string; name: string }
  | {
      ok: false
      error: string
      cleanup: string | null
      retry: string | null
      retryId?: string
      running?: true
      step: CreationStep | null
    }

export type OnboardingItemId = 'git' | 'node' | 'npm' | 'ffmpeg' | 'browser' | 'assistant' | 'tailscale'

export interface OnboardingLink {
  label: LocalizedText
  url: string
}

export interface OnboardingItem {
  id: OnboardingItemId
  name: string
  optional: boolean
  ok: boolean
  found: string | null
  missing: string
  links: OnboardingLink[]
}

export interface OnboardingReport {
  tools: ToolChecks
  items: OnboardingItem[]
  projectsDir: { path: string; problem: string | null }
  checkedAt: number
  seen: boolean
}

export type ConsoleAddressKind = 'local' | 'tailnet' | 'tailnet-direct' | 'lan'

export type ConsoleAddressAudience = 'this-computer' | 'browser' | 'desktop-client'

export type ConsoleAddressState = 'ok' | 'off' | 'busy' | 'problem'

export interface ConsoleAddress {
  kind: ConsoleAddressKind
  url: string | null
  audience: ConsoleAddressAudience
  state: ConsoleAddressState
  problem: string | null
  peerProblem: string | null
}

export interface TailnetIdentity {
  machine: string
  tailnet: string
}

export interface Reachability {
  https?: { port: number; locked: boolean; suggestion?: number; warning?: string }
  addresses: ConsoleAddress[]
  tailnet: TailnetIdentity | null
}

export interface PairingLink {
  kind: ConsoleAddressKind
  audience: ConsoleAddressAudience
  address: string
  url: string
  qrSvg: string | null
}

export interface PairingOffer {
  code: string
  expiresAt: number
  links: PairingLink[]
  tailnetProblem: string | null
}

export interface ThirdPartyPackage {
  name: string
  version: string
  license: string | null
  url: string
}

export interface ThirdPartyFile {
  version: string
  edition: 'personal' | 'release'
  source: 'workspace' | 'installed'
  packages: ThirdPartyPackage[]
}

export interface NoticeState {
  accepted: number | null
}

export interface DeviceSummary {
  id: string
  name: string
  pairedAt: number
  lastUsedAt: number
  current: boolean
}

export type PluginState = 'stopped' | 'starting' | 'running' | 'failed'

export type PluginScope = 'project' | 'global'

export type SidebarEntry = 'page' | 'panel'

export interface PluginWindowFiles {
  extensions: string[]
  dirs: string[] | null
}

export interface PluginWindowStatus {
  id: string
  name: LocalizedText
  icon: string | null
  viewUrl: string
  key: string | null
  newTab: boolean
  files: PluginWindowFiles | null
}

export type LocatedFile =
  | { state: 'file' | 'dir'; path: string }
  | { state: 'missing'; path: string }
  | { state: 'outside'; path: string }

export interface PluginStatus {
  projectId: string | null
  pluginId: string
  name: LocalizedText
  description: LocalizedText | null
  icon: string | null
  scope: PluginScope
  sidebar: SidebarEntry | null
  workspace?: PluginManifest['workspace']
  panel: boolean
  state: PluginState
  base: string
  viewUrl: string
  windows: PluginWindowStatus[]
  fileActions?: FileAction[]
  reason: string | null
  logTail: string[]
}

export interface OpenProjectResponse {
  project: ProjectDetail
  plugins: PluginStatus[]
}

export type StorageMoveState = 'pausing' | 'waiting' | 'moving' | 'verifying' | 'done' | 'failed' | 'cancelled'

export type StorageMoveMode = 'rename' | 'copy'

export interface StorageMove {
  from: string
  to: string
  state: StorageMoveState
  mode: StorageMoveMode | null
  doneBytes: number
  totalBytes: number
  doneFiles: number
  totalFiles: number
  current: string | null
  error: string | null
  waitingFor: string[]
  startedAt: number
  endedAt: number | null
}

export interface StorageUser {
  id: string
  name: LocalizedText
  prefix: string
}

export interface StorageOldFiles {
  dir: string
  prefixes: string[]
  bytes: number
  movedAt: number
}

export interface StorageStatus {
  revision: number
  kind: 'local'
  dir: string | null
  defaultDir: string
  stored: string | null
  unreadable: string | null
  free: number | null
  problem: string | null
  users: StorageUser[]
  move: StorageMove | null
  old: StorageOldFiles[]
}

export type StorageChangeResponse = { ok: true; status: StorageStatus } | { ok: false; error: string }

export interface StoragePlanPrefix {
  prefix: string
  files: number
  bytes: number
  conflict: boolean
}

export interface StorageTask {
  plugin: string
  label: string
  interruptible: boolean
}

export interface StoragePlan {
  from: string | null
  to: string
  same: boolean
  creates: boolean
  prefixes: StoragePlanPrefix[]
  files: number
  bytes: number
  sameDisk: boolean | null
  free: number | null
  writable: boolean
  tasks: StorageTask[]
  blockers: string[]
}

export type StoragePlanResponse = { ok: true; plan: StoragePlan } | { ok: false; error: string }

export type StorageOldResponse = { ok: true; leftovers: string[]; status: StorageStatus } | { ok: false; error: string }

export interface CreatedNotice {
  projectId: string
  threadId: string
  turnId: string
  targets: ViewLinkTarget[]
}

export type ConsoleEvent =
  | { type: 'plugin'; status: PluginStatus }
  | ({ type: 'created' } & CreatedNotice)
  | { type: 'storage'; storage: StorageStatus }
  | { type: 'reachability'; reachability: Reachability }
  | { type: 'creation'; creation: CreationProgress }
  | { type: 'thread'; thread: ThreadSummary }
  | { type: 'prediction-cleared'; threadId: string; turnId: string }
  | { type: 'thread-deleted'; threadId: string; projectId: string }
  | { type: 'project-deleted'; projectId: string }
  | { type: 'bookmarks'; projectId: string }
  | { type: 'items'; projectId: string | null }
  | { type: 'settings'; settings: SettingInfo[] }
  | { type: 'providers'; providers: ProviderStatus[] }
  | { type: 'climb'; climbId: string; projectId: string; threadId: string }
  | ({ type: 'build' } & BuildInfo)
  | { type: 'maintenance'; maintenance: MaintenanceView | null }
  | { type: 'migration'; migration: MigrationProgress | null }
  | { type: 'unsaved-query'; id: number }
  | { type: 'remote' }
  | { type: 'transfers'; threadId: string; transfers: AssetTransferView[] }

export interface AssetTransferView {
  id: string
  threadId: string
  name: string
  kind: 'machine' | 'project'
  to: string
  bytes: number
  total: number
  state: 'running' | 'done' | 'failed' | 'stopped'
  error: string | null
  at: number
}

export interface MaintenanceView {
  reason: 'update' | 'verify' | 'stop'
  to: string | null
  since: number
}

export const LOCAL_SERVICE_PATH = '/api/local-service'

export interface LocalServiceView {
  version: string
  platform: 'linux' | 'win32' | 'darwin'
  autostart: boolean | null
  problem: string | null
  busy: IdleReason[]
  waiting: IdleReason[] | null
}

export type LocalServiceStopMode = 'check' | 'wait' | 'now'

export interface LocalServiceStopResponse {
  stopped: boolean
  reasons: IdleReason[]
}

export const CONSOLE_SETTINGS = {
  newProjectsDir: 'console.newProjectsDir',
  tailnet: 'console.tailnet',
  lanDirect: 'console.lanDirect',
  language: 'console.language',
  autoTitles: 'console.autoTitles',
  composerPredictions: 'console.composerPredictions',
  machineName: 'console.machineName',
} as const

export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

export type SettingSource = 'default' | 'stored' | 'env'

export type SettingJson = SettingValue | null | SettingJson[] | { [key: string]: SettingJson }

export type SettingInputInfo = SettingInput | { type: 'json' }

export interface SettingNote {
  tone: 'info' | 'warning'
  text: string
  link: string | null
}

export interface SettingInfo {
  key: string
  section: string
  label: LocalizedText
  description: LocalizedText | null
  group: LocalizedText | null
  input: SettingInputInfo
  path: boolean
  pick: 'projects' | 'config' | null
  secret?: boolean
  defaultValue: SettingJson
  applies: SettingApplies
  env: string | null
  value: SettingJson
  source: SettingSource
  note: SettingNote | null
  pendingRestarts: number
  revisions?: string[]
  savedBy?: (string | null)[]
}

export const UPDATES_SECTION = 'updates'

export interface SettingsSectionInfo {
  id: string
  title: LocalizedText
  problem: string | null
  icon?: string | null
}

export interface AgentSkillView {
  plugin: string
  source: LocalizedText
  name: string
  title: string
  summary: string
  text: string
  chars: number
  problem: string | null
  removedAt: number | null
}

export interface OpeningTopicView {
  id: string
  title: string
  summary: string
  source: LocalizedText | null
  provider: ProviderId | null
  engines: Engine[] | null
  text: string
  chars: number
  problem: string | null
}

export interface AgentInstructionsView {
  language: Language
  skills: AgentSkillView[]
  opening: OpeningTopicView[]
  problems: { plugin: string; source: LocalizedText; problem: string }[]
}

export interface SettingsSnapshot {
  canManageLocalService?: boolean
  canSelectCodexLocal?: boolean
  sections: SettingsSectionInfo[]
  settings: SettingInfo[]
}

export type SettingResponse = { ok: true; setting: SettingInfo } | { ok: false; error: string; setting?: SettingInfo }

export interface SettingRestartResponse {
  restarted: number
}

export interface ApiError {
  error: string
}

export const THREAD_TITLE_MAX = 200

export const PROVIDER_IDS = AGENT_TOOLS
export type ProviderId = (typeof PROVIDER_IDS)[number]

export const PERMISSION_MODES = ['supervised', 'auto-accept-edits', 'auto', 'full-access'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

export interface ModelOption {
  id: string
  name: string
  description: string | null
  efforts: string[]
  defaultEffort: string | null
  fast: boolean
  ultracode: boolean
}

export interface ModelTraits {
  effort: string | null
  fast: boolean
  ultracode: boolean
}

export const DEFAULT_MODEL_TRAITS: ModelTraits = { effort: null, fast: false, ultracode: false }

export const PROVIDERS_SECTION = 'providers'

export const PROVIDER_SETTING_NAMES = [
  'enabled',
  'binaryPath',
  'homePath',
  'launchArgs',
  'environment',
  'accentColor',
  'hiddenModels',
  'modelOrder',
  'favoriteModels',
  'customModels',
  'autoCompactWindow',
  'updateChannel',
  'authMode',
  'credentials',
] as const
export type ProviderSettingName = (typeof PROVIDER_SETTING_NAMES)[number]

export function providerSettingKey(provider: ProviderId, name: ProviderSettingName) {
  return `providers.${provider}.${name}`
}

export interface ProviderEnvironmentVariable {
  name: string
  sensitive: boolean
  value?: string
}

export interface CustomModel {
  id: string
  name: string
}

export interface ProviderAccount {
  email: string | null
  plan: string | null
}

export type VersionAdvisoryStatus = 'current' | 'behind' | 'unknown'

export interface ProviderVersionAdvisory {
  status: VersionAdvisoryStatus
  latestVersion: string | null
  method: string
  command: string | null
  canUpdate: boolean
  message: string | null
}

export type ProviderUpdateStatus = 'running' | 'succeeded' | 'failed' | 'unchanged'

export interface ProviderUpdateState {
  status: ProviderUpdateStatus
  message: string
  output: string | null
  startedAt: number
  finishedAt: number | null
}

export const AGY_DEFAULT_MODEL = 'agy:default'

export function canSendToProvider(status: ProviderStatus | undefined) {
  return Boolean(
    status?.enabled !== false &&
      status?.installed &&
      (status.loggedIn || (status.id === 'antigravity' && status.loggedIn === null && !status.problem)),
  )
}

export interface ProviderStatus {
  id: ProviderId
  name: string
  enabled: boolean
  installed: boolean
  executable: string | null
  version: string | null
  loggedIn: boolean | null
  account: ProviderAccount | null
  models: ModelOption[]
  defaultModel: string | null
  problem: string | null
  problemAction?: 'settings'
  preparing?: string | null
  checkedAt: number
  advisory: ProviderVersionAdvisory | null
  update: ProviderUpdateState | null
  codexAuth?: CodexAuthState
  codexLocal?: {
    selected: boolean
    status: Pick<
      ProviderStatus,
      'installed' | 'loggedIn' | 'account' | 'models' | 'defaultModel' | 'problem' | 'problemAction' | 'preparing'
    > | null
  }
  codexTestLogin?: boolean
}

export type CodexAuthMethod = 'chatgpt' | 'apiKey'

export type CodexAuthActionResponse =
  | { ok: true; flowId?: string; url?: string; warning?: string | null }
  | { ok: false; error: string }

export interface CodexAccountInfo {
  clientId: string
  email: string | null
  plan: string | null
  signedIn: boolean
  active: boolean
  planUsage: boolean
}

export interface CodexAuthState {
  method: CodexAuthMethod | null
  apiKey: boolean
  accounts: CodexAccountInfo[]
  pending: { flowId: string; url: string; startedAt: number } | null
  error: string | null
  notice: string | null
}

export type UpdateProviderResponse = { ok: true } | { ok: false; error: string }

export interface ComposerDefaults {
  provider: ProviderId
  permissionMode: PermissionMode
  models: Partial<Record<ProviderId, string>>
  efforts: Partial<Record<ProviderId, string>>
}

export interface ProvidersResponse {
  providers: ProviderStatus[]
  defaults: ComposerDefaults
}

export type ThreadState = 'idle' | 'running' | 'waiting'

export const CONSOLE_MCP_NAME = 'console'
export const THREAD_WINDOW = 'console.thread'
export const MAX_SUBTASK_DEPTH = 3

export const SUBTASK_STATUSES = ['running', 'completed', 'failed', 'interrupted', 'cancelled'] as const
export type SubtaskStatus = (typeof SUBTASK_STATUSES)[number]

export const SUBTASK_ISOLATIONS = ['shared', 'worktree'] as const
export type SubtaskIsolation = (typeof SUBTASK_ISOLATIONS)[number]

export interface ThreadWorktree {
  branch: string
  dir: string
}

export interface SubtaskSummary {
  id: string
  status: SubtaskStatus
  result: string | null
  finishedAt: number | null
}

export const TITLE_SOURCES = ['rule', 'auto', 'owner', 'agent'] as const
export type TitleSource = (typeof TITLE_SOURCES)[number]

export type TurnEnding = 'completed' | 'failed' | 'stopped'

export interface LastTurn {
  seq?: number
  outcome: TurnEnding
  endedAt: number
  error?: string
  failure?: AgentFailure
}

export interface ThreadStopTarget {
  turnId: string
  seq: number
  waiting: boolean
}

export interface ThreadSummary extends ModelTraits {
  codexLocal?: boolean
  codexLocalOnly?: boolean
  stopTarget?: ThreadStopTarget
  recoveryTurnId?: string
  historyThrough?: number
  id: string
  projectId: string
  provider: ProviderId
  model: string
  permissionMode: PermissionMode
  title: string
  titleSource: TitleSource
  createdAt: number
  updatedAt: number
  actedAt: number
  seenAt: number | null
  lastTurn: LastTurn | null
  attentionDismissedAt: number | null
  state: ThreadState
  pinned: boolean
  pinnedAt: number | null
  archived: boolean
  parentId: string | null
  subtask: SubtaskSummary | null
  worktree: ThreadWorktree | null
}

export interface SubtaskOrigin {
  parentId: string
  taskId: string
}

export interface SubtaskNote {
  resultSeq?: number
  taskId: string
  threadId: string
  title: string
  status: SubtaskStatus | 'question'
}

export interface ThreadSender {
  threadId: string
  title: string
}

export type ItemStatus = 'running' | 'completed' | 'failed' | 'declined' | 'interrupted'

export type SteerState = 'pending' | 'delivered' | 'resent' | 'dropped'

export interface FileChange {
  path: string
  movePath?: string
  kind: 'add' | 'update' | 'delete'
  diff: string | null
}

export const CODEX_IMAGE_TOOL = 'image_gen.imagegen'

export interface ToolImage {
  hash: string
  mimeType: string
  caption: string | null
}

export interface PlanStep {
  text: string
  status: 'pending' | 'in_progress' | 'completed'
}

export type ThreadItem =
  | {
      type: 'user'
      text: string
      note?: string
      card?: LegacyHandoffCard
      cards?: HandoffCard[]
      cardsDelivered?: true
      toldScopes?: string
      pick?: PickInfo
      images?: ToolImage[]
      steer?: SteerState
      context?: string
      contextSummary?: string
      subtasks?: SubtaskNote[]
      subtaskOrigin?: SubtaskOrigin
      from?: ThreadSender
    }
  | { type: 'assistant'; text: string; streaming: boolean }
  | { type: 'reasoning'; text: string; streaming: boolean }
  | { type: 'command'; command: string; output: string; exitCode: number | null; status: ItemStatus }
  | { type: 'file_change'; changes: FileChange[]; status: ItemStatus; error?: string }
  | { type: 'file_read'; tool: string; target: string; status: ItemStatus }
  | {
      type: 'tool'
      name: string
      title?: string
      subject?: string
      input: string
      output: string
      status: ItemStatus
      images?: ToolImage[]
    }
  | { type: 'plan'; explanation: string | null; steps: PlanStep[] }
  | { type: 'notice'; tone: 'info' | 'warning' | 'error'; text: string; failure?: AgentFailure }
  | CardItem

export interface CardItem {
  type: 'card'
  plugin: string
  window: string
  key: string | null
  params: Record<string, string>
  title: string
}

export type TurnFileStatus = 'added' | 'modified' | 'deleted' | 'renamed'

export interface PluginRef {
  id: string
  name: LocalizedText
}

export interface TurnFile {
  path: string
  previousPath: string | null
  status: TurnFileStatus
  additions: number | null
  deletions: number | null
  plugin?: PluginRef
}

export type FailureKind =
  | 'auth'
  | 'usage'
  | 'rateLimit'
  | 'contextWindow'
  | 'badRequest'
  | 'server'
  | 'network'
  | 'exited'
  | 'startup'
  | 'unknown'

export type FailureAction = 'settings' | 'usage'

export interface AgentFailure {
  codexInputSession?: string | null
  recoveryFailed?: boolean
  kind: FailureKind
  retryable: boolean
  service: string | null
  status: number | null
  reason: string | null
  action: FailureAction | null
  detail: string | null
}

export interface TurnRetry {
  attempt: number
  max: number
  delayMs: number
  waiting: boolean
  error: string
  failure: AgentFailure
}

export type TurnEvent =
  | { type: 'started' }
  | { type: 'completed'; retries?: number; error?: string; failure?: AgentFailure }
  | { type: 'interrupted'; reason: string | null }
  | { type: 'failed'; error: string; failure?: AgentFailure; retries?: number }
  | ({ type: 'retrying' } & TurnRetry)
  | {
      type: 'changes'
      files: TurnFile[]
      ownerEdits: string[]
      uncertain?: string[]
      plugins?: PluginTurnChange[]
    }
  | { type: 'undone'; paths: string[]; kept?: string[]; plugins?: PluginTurnUndone[] }

export interface PluginTurnChange {
  plugin: string
  name: LocalizedText
  summary: string | null
  items: string[]
}

export interface PluginTurnUndone {
  plugin: string
  name: LocalizedText
  summary: string | null
}

export interface TurnChanges {
  turnId: string
  files: TurnFile[]
  ownerEdits: string[]
  uncertain: string[]
  plugins: PluginTurnChange[]
  undone: boolean
}

export interface TurnPatch {
  path: string
  patch: string
  binary: boolean
  truncated: boolean
}

export interface UndoConflict {
  path: string
  reason: string
  lines: { start: number; end: number } | null
  excerpt: string | null
}

export interface UndoConfirm {
  plugin: string
  name: LocalizedText
  items: string[]
}

export type UndoResponse =
  | { ok: true; paths: string[]; kept: string[]; plugins: PluginTurnUndone[] }
  | { ok: false; error: string; conflicts: UndoConflict[]; confirm?: UndoConfirm[] }

export type ApprovalDecision = 'accept' | 'decline' | 'cancel'

export interface QuestionOption {
  label: string
  description: string
  preview?: string
}

export interface Question {
  header: string
  question: string
  options: QuestionOption[]
  multiSelect: boolean
}

export interface QuestionAnswer {
  picked: string[]
  other: string | null
  note: string | null
}

export type ApprovalRequest =
  | { kind: 'command'; command: string; cwd: string | null; reason: string | null }
  | { kind: 'file_change'; changes: FileChange[]; reason: string | null }
  | { kind: 'tool'; name: string; input: string; reason: string | null }
  | { kind: 'permissions'; permissions: string; reason: string | null }
  | { kind: 'question'; questions: Question[] }

export type ApprovalEvent =
  | ({ state: 'pending'; turnId: string; itemId: string | null } & ApprovalRequest)
  | {
      state: 'resolved'
      decision: ApprovalDecision | 'expired'
      feedback: string | null
      answers?: QuestionAnswer[]
      answeredBy?: ThreadSender
    }

export interface LastReply {
  lead: string | null
}

export interface PendingApprovalView {
  approvalId: string
  threadId: string
  itemId: string | null
  request: ApprovalRequest
}

export type ThreadEvent =
  | { seq: number; threadId: string; kind: 'item'; itemId: string; turnId: string; at: number; data: ThreadItem }
  | { seq: number; threadId: string; kind: 'turn'; itemId: string; turnId: string; at: number; data: TurnEvent }
  | { seq: number; threadId: string; kind: 'approval'; itemId: string; turnId: string; at: number; data: ApprovalEvent }

export interface ThreadBacklog {
  kind: 'backlog'
  seq: number
  events: ThreadEvent[]
}

export type ThreadStreamMessage = ThreadEvent | ThreadBacklog

export interface ThreadSettings extends Partial<ModelTraits> {
  model: string
  permissionMode: PermissionMode
}

export interface UploadImage {
  data: string
  mimeType: string
}

export const HANDOFF_CARD_LIMIT = 5

export interface LegacyHandoffCard {
  title: string
  text: string
}

export interface HandoffCard {
  source?: CitationSource
  preview?: CardPreview
  title: string
  text: string
  pick?: PickInfo
  images?: ToolImage[]
  omittedImages?: number
}

export type HandOffResponse = { ok: true; thread: ThreadSummary; link: string } | { ok: false; error: string }

export interface HandoffCardInput {
  source?: CitationSource
  preview?: CardPreview
  title: string
  text: string
  pick?: PickInfo | null
  images?: UploadImage[]
  omittedImages?: number
  request?: string
}

export interface MessageInput {
  text: string
  cards?: HandoffCardInput[]
  pick?: PickInfo | null
  images?: UploadImage[]
  context?: string
  contextSummary?: string
}

export interface CreateThreadBody extends ThreadSettings, MessageInput {
  codexLocal?: boolean
  provider: ProviderId
  remember?: boolean
}

export interface UpdateThreadSettingsBody extends Partial<ThreadSettings> {
  remember?: boolean
}

export interface InputRecovery {
  turnId: string
  intent: 'continue' | 'message'
}

export interface SendMessageBody extends MessageInput {
  codexLocal?: boolean
  recovery?: InputRecovery
  steer?: boolean
}

export type SendMessageResponse = { thread: ThreadSummary; delivery: MessageDelivery } | { needsInput: string }

export interface PinThreadBody {
  pinned: boolean
}

export interface ArchiveThreadBody {
  archived: boolean
}

export type ThreadChangeResponse = { ok: true; thread: ThreadSummary } | { ok: false; error: string }

export interface WorktreeLeftover {
  branch: string
  dir: string
  commits: string[]
  commitCount: number
  uncommitted: string[]
  uncommittedCount: number
}

export interface ThreadDeletePreview {
  worktree: (ThreadWorktree & { removed: boolean; leftover: WorktreeLeftover | null }) | null
}

export interface DeleteThreadBody {
  confirmed?: boolean
}

export type DeleteThreadResponse =
  | { ok: true; failure?: string }
  | { ok: false; error: string; leftover?: WorktreeLeftover }

export interface DeleteLine {
  text: string
  items: string[]
}

export interface DeleteFailure {
  text: string
  path: string | null
}

export interface ProjectDeletePluginPart {
  plugin: string
  name: LocalizedText
  global: boolean
  deletes: DeleteLine[]
  keeps: DeleteLine[]
}

export interface ProjectDeleteBusyThread {
  threadId: string
  title: string
  reason: string
}

export type ProjectDeleteDir =
  | { state: 'delete'; size: number | null }
  | { state: 'keep'; reason: string }
  | { state: 'gone' }

export interface ProjectDeletePreview {
  project: { id: string; name: string; title: string | null; dir: string }
  threads: number
  worktrees: string[]
  busy: ProjectDeleteBusyThread[]
  dir: ProjectDeleteDir
  plugins: ProjectDeletePluginPart[]
  blocked: string | null
}

export type ProjectDeletePreviewResponse = { ok: true; preview: ProjectDeletePreview } | { ok: false; error: string }

export interface DeleteProjectBody {
  confirm: string
}

export type DeleteProjectResponse =
  | { ok: true; failures: DeleteFailure[] }
  | { ok: false; error: string; busy: ProjectDeleteBusyThread[] }

export interface ApprovalResponseBody {
  decision: ApprovalDecision
  feedback?: string
  answers?: QuestionAnswer[]
}

export interface UpdatesResponse {
  state: UpdateState | null
  onHost?: boolean
  problem?: string
}

export const REMOTE_SCOPES = ['read', 'edit', 'check', 'render'] as const
export type RemoteScope = (typeof REMOTE_SCOPES)[number]
export const REMOTE_GRANT_DEFAULT_DAYS = 30

export interface RemoteIdentityView {
  name: string
  fingerprint: string
}

export interface RemotePeerView {
  id: string
  name: string
  fingerprint: string
  confirmed: boolean
  adding?: boolean
  upgrade?: { side: 'local' | 'peer'; version?: string }
  online: boolean
  lastSeenAt: number | null
  address: string | null
  problem: string | null
}

export interface RemoteGrantView {
  firstGeneration: number
  peerId: string
  projectId: string
  scopes: RemoteScope[]
  expiresAt: number
  generation: number
  revokedAt: number | null
}

export type RemoteProjectStatus = 'online' | 'offline' | 'revoked' | 'expired' | 'unconfirmed'

export const REMOTE_PLUGIN_VERSIONS = Object.freeze({ storyboard: 1, shotlist: 1, editor: 1 })
export type RemotePlugin = keyof typeof REMOTE_PLUGIN_VERSIONS
export type RemotePluginVersions = Record<RemotePlugin, number>

export interface RemotePluginIssue {
  plugin: RemotePlugin
  caller: number | null
  host: number | null
}

export function availableRemoteScopes(scopes: readonly RemoteScope[], issues?: RemotePluginIssue[]) {
  if (!issues?.some((item) => item.plugin === 'editor')) return scopes
  const shotlist = !issues.some((item) => item.plugin === 'shotlist')
  return scopes.filter((scope) => scope !== 'render' && (scope !== 'check' || shotlist))
}

export interface RemoteProjectView {
  pluginIssues?: RemotePluginIssue[]
  generation: number
  fingerprint: string
  peerId: string
  peerName: string
  projectId: string
  name: string
  title: string | null
  engine: string | null
  scopes: RemoteScope[]
  expiresAt: number
  status: RemoteProjectStatus
  limited: string | null
}

export interface RemoteUploadRoute {
  generation: number
  machine: string
  direct: { bases: string[]; fingerprint: string } | null
}

export interface RemoteGrantorView {
  agentPeers?: string[]
  peers: RemotePeerView[]
  grants: RemoteGrantView[]
  projects: { id: string; name: string; title: string | null }[]
}

export interface RemoteView {
  agentSyncPending?: string[]
  agents?: { peerId: string; grant: string; pluginIssues?: RemotePluginIssue[] }[]
  pendingRemovals?: string[]
  identity: RemoteIdentityView
  grantors: RemotePeerView[]
  projects: RemoteProjectView[]
  grantor: RemoteGrantorView | null
}

export interface RemoteInviteResponse {
  code: string
  expiresAt: number
  identity: RemoteIdentityView
}

export interface RemoteConnectResponse {
  ok: boolean
  peer?: RemotePeerView
  error?: string
}

export interface RemoteAuditEntry {
  initiatorId: string | null
  initiatorName: string | null
  id: number
  peerId: string
  peerName: string
  generation: number | null
  at: number
  session: string | null
  kind: string
  projectId: string | null
  target: string | null
  ok: boolean
  detail: string | null
}

export interface AgentSelection {
  project: string
  agent: string
  grant: string
  session?: string
}

export interface AgentSessionView {
  question?: { task: string; seq: number; ready: boolean }
  outcome?: TurnEnding
  id: string
  title: string
  state: ThreadState
  updatedAt: number
  lineage: string
}

export interface AgentEntry {
  seq: number
  kind: 'user' | 'assistant' | 'tool' | 'notice' | 'changes'
  text: string
  image?: string
}

export interface AgentHistory {
  sessions: AgentSessionView[]
  entries: AgentEntry[]
}

export interface AgentChoice extends AgentHistory {
  receiptUnavailable?: true
  accepted?: string
  pluginIssues?: RemotePluginIssue[]
  stamp: string | null
  scopes: RemoteScope[]
  problem: string | null
}
