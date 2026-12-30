import { homedir, hostname } from 'node:os'
import {
  ambientLanguage,
  CardPreview,
  CitationSource,
  COMPOSE_TEXT_LIMIT,
  COMPOSE_TITLE_LIMIT,
  copyOf,
  DELEGATE_NOTE_LIMIT,
  Language,
  MODEL_CONTEXT_SUMMARY_LIMIT,
  MODEL_CONTEXT_TEXT_LIMIT,
  PickInfo,
  PROJECT_REMOVED_EVENT,
  ProjectId,
  parseLanguage,
  ToolAudience,
  VIEW_IMAGE_BASE64_LIMIT,
  VIEW_IMAGE_LIMIT,
  VIEW_TEXT_LIMIT,
  ViewImageType,
} from '@dfs/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  type AddProjectResponse,
  type BrowsePlacesResponse,
  CONSOLE_SETTINGS,
  type CreateProjectResponse,
  type DeleteProjectResponse,
  type DeleteThreadResponse,
  type DeviceSummary,
  type DirectoryCheckResponse,
  HANDOFF_CARD_LIMIT,
  type HandOffResponse,
  type LastReply,
  type LocatedFile,
  type MakeDirectoryResponse,
  type NativePickResponse,
  type NoticeState,
  type OpenProjectResponse,
  type PairResponse,
  PERMISSION_MODES,
  PROVIDER_IDS,
  type ProjectDeletePreviewResponse,
  type ProjectList,
  type ProvidersResponse,
  providerSettingKey,
  type Reachability,
  type SendMessageResponse,
  type SessionInfo,
  type SettingResponse,
  type SettingRestartResponse,
  type StorageChangeResponse,
  type StorageOldResponse,
  type StoragePlanResponse,
  type ThreadChangeResponse,
  type ThreadDeletePreview,
  type UpdateProviderResponse,
} from '../shared/api.ts'
import { firstSentence } from '../shared/first-sentence.ts'
import type { ModelEditResponse } from '../shared/provider-models.ts'
import { threadGoneMessage } from '../shared/thread-actions.ts'
import { type CodexLocalLogin, visibleProviders } from './agents/codex-local.ts'
import type { ProviderRegistry } from './agents/registry.ts'
import { browseDirectory, browsePlaces, checkDirectory, expandedStart, makeDirectory } from './browse.ts'
import type { Climbs } from './climbs/climbs.ts'
import { mountClimbRoutes } from './climbs/routes.ts'
import { type CodexAuthRoutesDeps, codexAuthRoutes } from './codex-auth-routes.ts'
import type { Connections } from './connections.ts'
import { claimLanguage } from './console-settings.ts'
import { embedCookie, forwardedProto, sessionCookie } from './cookies.ts'
import { codexCopy } from './copy/agents/codex.ts'
import { appCopy } from './copy/app.ts'
import { browseCopy } from './copy/browse.ts'
import { tailnetCopy } from './copy/tailnet.ts'
import { conversationsCopy } from './copy/threads/conversations.ts'
import { titlesCopy } from './copy/titles.ts'
import { type Database, transaction } from './db.ts'
import { developmentVersion } from './dev-version.ts'
import { acceptedNoticeVersion, acceptNotice, createDevice, type Device, listDevices, revokeDevice } from './devices.ts'
import { type EmbedCodes, pairEmbedded } from './embed.ts'
import { FileWriteError } from './file-writes.ts'
import { type FilesRoutesDeps, mountFilesRoutes } from './files-routes.ts'
import type { ProjectItems } from './items/project-items.ts'
import { mountItemsRoutes } from './items/routes.ts'
import { type LocalService, mountLocalServiceRoutes } from './local-service.ts'
import { isMediaHash, type MediaStore } from './media.ts'
import { isLoopbackHost, type NativePicker } from './native-picker.ts'
import type { Onboarding } from './onboarding.ts'
import { AwaitingResultError, type Orchestrator, OrchestratorError } from './orchestrator/orchestrator.ts'
import { type ConsumeFailure, consumePairingCode, issuePairingCode } from './pairing-codes.ts'
import { pairingOffer } from './pairing-links.ts'
import { HOST_PLATFORM } from './paths.ts'
import { mountFileActionsRoutes } from './plugins/file-actions.ts'
import type { PluginHost } from './plugins/host.ts'
import type { ProjectCreator } from './project-creation.ts'
import type { ProjectDeletion } from './project-deletion.ts'
import { locateProjectFile } from './project-files.ts'
import { ProjectError, type Projects, projectEngineOf } from './projects.ts'
import { editProviderModels, ModelEditBody } from './provider-settings.ts'
import { mountAssetsRelayRoutes } from './remote/assets-route.ts'
import { mountRemoteRoutes, type RemoteService } from './remote/service.ts'
import { delegatedProject, delegatedSession, delegatedTurn } from './remote/task-protocol.ts'
import type { RemoteThreads } from './remote/threads.ts'
import { httpsPort } from './serve-ports.ts'
import { SettingError, type Settings } from './settings.ts'
import type { Storage } from './storage.ts'
import { agentInstructionsView, readAgentSources } from './threads/agent-instructions.ts'
import { type Conversations, RecoveryBlocked, ThreadError, UNDO_KEEP_MESSAGE } from './threads/conversations.ts'
import { isAssetSource } from './threads/fresh-cards.ts'
import { panelWindows } from './threads/link-instructions.ts'
import { removedSkills, removeSkill, restoreSkill } from './threads/removed-skills.ts'
import { threadExamples } from './threads/thread-examples.ts'
import type { ThreadTitles } from './titles/thread-titles.ts'
import type { Transfers } from './transfers.ts'
import { mountUpdateRoutes, type UpdatesBridge } from './updates.ts'

export interface AppDeps {
  db: Database
  embedCodes?: Pick<EmbedCodes, 'consume'>
  projects: Projects
  host: PluginHost
  connections: Connections
  conversations: Conversations
  settings: Settings
  creator: ProjectCreator
  home?: string
  registry: ProviderRegistry
  media?: Pick<MediaStore, 'read'>
  storage?: Pick<Storage, 'status' | 'change' | 'plan' | 'decide' | 'removeOld' | 'placeProblem'>
  nativePicker?: Pick<NativePicker, 'pick'> | null
  deletion?: Pick<ProjectDeletion, 'preview' | 'delete' | 'retry'>
  climbs?: Climbs
  orchestrator?: Pick<Orchestrator, 'handOff' | 'checkSubtask' | 'continueSubtask'>
  codexAuth?: CodexAuthRoutesDeps
  codexLocal?: CodexLocalLogin
  changePort?: (port: number, expected: number) => Promise<{ error?: string; suggestion?: number }>
  reachability?: () => Reachability
  onboarding?: Pick<Onboarding, 'report' | 'markSeen'>
  updates?: UpdatesBridge | null
  localService?: LocalService | null
  files?: Omit<FilesRoutesDeps, 'conversations' | 'changed'>
  items?: ProjectItems
  titles?: Pick<ThreadTitles, 'retitle'>
  remote?: RemoteService | null
  remoteThreads?: Pick<RemoteThreads, 'summaries' | 'owns'> | null
  transfers?: Pick<Transfers, 'list' | 'stop'> | null
}

export type AppEnv = { Bindings: { device: Device | null; onHost?: boolean } }

function pairFailure(reason: ConsumeFailure) {
  return { ok: false, reason, error: copyOf(appCopy).pairFailures[reason] } satisfies PairResponse
}

const PairBody = z.object({ token: z.string().min(1).max(64) })
const NoticeBody = z.object({ version: z.number().int().min(1).max(1_000_000) })
const HandOffBody = z.object({
  parentId: z.string().min(1).max(100).nullable(),
  projectId: z.string().min(1).max(100).nullable(),
  title: z.string().trim().min(1).max(COMPOSE_TITLE_LIMIT),
  text: z.string().trim().min(1).max(COMPOSE_TEXT_LIMIT),
  stoppedNote: z.string().trim().min(1).max(DELEGATE_NOTE_LIMIT).optional(),
  audience: ToolAudience.optional(),
})
const AddProjectBody = z.object({ path: z.string().trim().min(1).max(4096) })
const CreateProjectBody = z.strictObject({
  dir: z.string().optional(),
  slug: z.string().max(128),
  title: z.string().max(400).optional(),
})
const RetryCreationBody = z.object({
  dir: z.string().optional(),
  name: z.string().max(200),
  id: ProjectId.optional(),
  recover: z.boolean().optional(),
})
const ModelId = z.string().trim().min(1).max(200)
const Effort = z.string().trim().min(1).max(40).nullable()
const TraitFields = { effort: Effort.optional(), fast: z.boolean().optional(), ultracode: z.boolean().optional() }
const UploadImage = z.object({ data: z.string().min(1).max(VIEW_IMAGE_BASE64_LIMIT), mimeType: ViewImageType })
const HandoffCardInput = z.object({
  source: CitationSource.optional(),
  preview: CardPreview.optional(),
  title: z.string().trim().min(1).max(COMPOSE_TITLE_LIMIT),
  text: z.string().trim().min(1).max(COMPOSE_TEXT_LIMIT),
  pick: PickInfo.nullable().optional(),
  images: z.array(UploadImage).max(VIEW_IMAGE_LIMIT).optional(),
  omittedImages: z
    .number()
    .int()
    .min(0)
    .max(VIEW_IMAGE_LIMIT * HANDOFF_CARD_LIMIT)
    .optional(),
  request: z.string().max(COMPOSE_TEXT_LIMIT).optional(),
})
const MessageFields = {
  text: z.string().trim().max(VIEW_TEXT_LIMIT),
  cards: z.array(HandoffCardInput).max(HANDOFF_CARD_LIMIT).optional(),
  pick: PickInfo.nullable().optional(),
  images: z.array(UploadImage).max(VIEW_IMAGE_LIMIT).optional(),
  context: z.string().trim().max(MODEL_CONTEXT_TEXT_LIMIT).optional(),
  contextSummary: z.string().trim().max(MODEL_CONTEXT_SUMMARY_LIMIT).optional(),
}
type MessageFieldsBody = z.infer<z.ZodObject<typeof MessageFields>>
const hasContent = (body: MessageFieldsBody) => body.text.length > 0 || Boolean(body.cards?.length)
const withinImageLimit = (body: MessageFieldsBody) =>
  (body.images?.length ?? 0) + (body.cards ?? []).reduce((sum, card) => sum + (card.images?.length ?? 0), 0) <=
  VIEW_IMAGE_LIMIT
const CreateThreadBody = z
  .object({
    provider: z.enum(PROVIDER_IDS),
    model: ModelId,
    permissionMode: z.enum(PERMISSION_MODES),
    ...TraitFields,
    ...MessageFields,
    codexLocal: z.boolean().optional(),
    remember: z.boolean().optional(),
  })
  .refine(hasContent)
  .refine(withinImageLimit)
const SubtaskTarget = z.strictObject({
  threadId: z.string().min(1).max(100),
  taskId: z.string().min(1).max(100),
  seq: z.int().positive(),
  finishedAt: z.int().nonnegative(),
  provider: z.enum(PROVIDER_IDS),
  model: ModelId,
  permissionMode: z.enum(PERMISSION_MODES),
})
const ContinueSubtaskBody = z.union([
  SubtaskTarget.extend({ checkOnly: z.literal(true) }),
  SubtaskTarget.extend({ text: z.string().trim().min(1).max(COMPOSE_TEXT_LIMIT) }),
])

const SendMessageBody = z
  .object({
    ...MessageFields,
    codexLocal: z.boolean().optional(),
    steer: z.boolean().optional(),
    recovery: z.object({ turnId: z.string().min(1), intent: z.enum(['continue', 'message']) }).optional(),
  })
  .refine(hasContent)
  .refine(withinImageLimit)
const SettingsBody = z
  .object({
    model: ModelId.optional(),
    permissionMode: z.enum(PERMISSION_MODES).optional(),
    ...TraitFields,
    remember: z.boolean().optional(),
  })
  .refine(({ remember: _remember, ...settings }) => Object.values(settings).some((value) => value !== undefined))
const TitleBody = z.object({ title: z.string().max(500) })
const PinBody = z.object({ pinned: z.boolean() })
const SeenBody = z.object({ unseen: z.boolean().optional() })
const ArchiveBody = z.object({ archived: z.boolean() })
const StopThreadBody = z.strictObject({
  turnId: z.string().regex(/^turn_[^\s]+$/),
  seq: z.int().positive(),
  waiting: z.boolean(),
})
const PredictionBody = StopThreadBody.pick({ turnId: true })
const DeleteThreadBody = z.object({ confirmed: z.boolean().optional() })
const DefaultsBody = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().trim().max(200),
  permissionMode: z.enum(PERMISSION_MODES),
  effort: Effort.optional(),
})
const StorageBody = z.object({ dir: z.string().trim().min(1).max(4096) })
const StorageWaitBody = z.object({ wait: z.boolean() })
const BrowseCheckBody = z.object({
  path: z.string().trim().min(1).max(4096),
  purpose: z.enum(['storage', 'projects', 'config', 'project', 'read', 'write']),
})
const MakeDirectoryBody = z.object({ parent: z.string().trim().min(1).max(4096), name: z.string().max(255) })
const NativePickBody = z.object({ start: z.string().max(4096).optional() })
const DeleteProjectBody = z.object({ confirm: z.string().max(500) })
const SettingBody = z
  .object({
    value: z.unknown(),
    revisions: z.array(z.string().max(100)).max(200).optional(),
    attempt: z.string().min(1).max(100).optional(),
  })
  .refine((body) => body.value !== undefined)
const LanguageClaimBody = z.object({ language: Language })
const QuestionAnswerBody = z.object({
  picked: z.array(z.string().max(500)).max(10),
  other: z.string().max(4000).nullable(),
  note: z.string().max(2000).nullable(),
})

const ApprovalBody = z.object({
  decision: z.enum(['accept', 'decline', 'cancel']),
  feedback: z.string().max(2000).optional(),
  answers: z.array(QuestionAnswerBody).max(10).optional(),
})

async function readBody(c: { req: { json: () => Promise<unknown> } }) {
  return c.req.json().catch(() => null)
}

function userError(error: unknown) {
  if (error instanceof ProjectError) return error.message
  throw error
}

export function createApp({
  db,
  embedCodes,
  projects,
  host,
  connections,
  conversations,
  settings,
  creator,
  registry,
  home = homedir(),
  media,
  storage,
  nativePicker,
  deletion,
  climbs,
  orchestrator,
  codexAuth,
  codexLocal,
  changePort,
  reachability,
  onboarding,
  updates = null,
  localService = null,
  files,
  items,
  titles,
  remote = null,
  remoteThreads = null,
  transfers = null,
}: AppDeps) {
  const app = new Hono<AppEnv>().basePath('/api')
  const forgetFiles = (projectId: string) => {
    files?.seen.forget(projectId)
    files?.hub.forget(projectId)
    items?.forgetFiles(projectId)
  }

  app.onError((error, c) => {
    if (error instanceof ProjectError) return c.json({ error: error.message }, error.status)
    if (error instanceof ThreadError) return c.json({ error: error.message }, error.status)
    if (error instanceof SettingError) return c.json({ error: error.message }, error.status)
    if (error instanceof FileWriteError)
      return c.json({ error: error.message, code: error.code }, error.status as 400 | 404 | 409 | 423)
    console.error(error)
    return c.json({ error: copyOf(appCopy).internalError }, 500)
  })

  app.post('/pair', async (c) => {
    const body = PairBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json(pairFailure('unknown'), 400)
    const userAgent = c.req.header('user-agent') ?? ''
    const secure = forwardedProto({ 'x-forwarded-proto': c.req.header('x-forwarded-proto') }) === 'https'
    if (secure && embedCodes?.consume(body.data.token)) {
      const paired = pairEmbedded(db, c.req.header('cookie'), userAgent)
      for (const id of paired.revoked) setImmediate(() => connections.disconnect(id))
      c.header('set-cookie', embedCookie(paired.token))
      c.header('cache-control', 'no-store')
      return c.json({ ok: true, device: { id: paired.device.id, name: paired.device.name } } satisfies PairResponse)
    }
    const result = transaction(db, () => {
      const consumed = consumePairingCode(db, body.data.token)
      return consumed.ok ? { ok: true as const, ...createDevice(db, userAgent) } : consumed
    })
    if (!result.ok) return c.json(pairFailure(result.reason))
    c.header('set-cookie', sessionCookie(result.token, secure))
    c.header('cache-control', 'no-store')
    return c.json({ ok: true, device: { id: result.device.id, name: result.device.name } } satisfies PairResponse)
  })

  app.use('*', async (c, next) => {
    if (!c.env?.device) return c.json({ error: copyOf(appCopy).needsPairing }, 401)
    await next()
  })

  const unavailable = () => new ThreadError(404, threadGoneMessage())
  app.use('/threads/:id/*', async (c, next) => {
    if (delegatedSession(c.req.param('id'))) throw unavailable()
    await next()
  })
  app.use('/projects/:id/*', async (c, next) => {
    if (delegatedProject(c.req.param('id'))) throw unavailable()
    await next()
  })
  app.use('/turns/:id/*', async (c, next) => {
    const id = c.req.param('id')
    if (id.startsWith(delegatedTurn('')) || delegatedSession(conversations.store.threadOfTurn(id))) throw unavailable()
    await next()
  })

  app.get('/health', (c) => c.json({ ok: true, name: 'console' }))

  if (climbs) mountClimbRoutes(app, climbs)
  if (files)
    mountFilesRoutes(app, {
      ...files,
      conversations,
      changed: (projectId, moved) => items?.filesChanged(projectId, moved),
    })
  if (items) mountItemsRoutes(app, items)
  mountFileActionsRoutes(app, { host, projects })

  app.get('/session', (c) => {
    const device = c.env.device as Device
    const version = developmentVersion()
    const host = version ? { name: settings.get<string>(CONSOLE_SETTINGS.machineName), version } : { name: hostname() }
    return c.json({ device: { id: device.id, name: device.name }, host } satisfies SessionInfo)
  })

  app.post('/activity', (c) => c.body(null, 204))

  app.get('/devices', (c) => {
    const current = (c.env.device as Device).id
    const devices: DeviceSummary[] = listDevices(db).map((device) => ({
      id: device.id,
      name: device.name,
      pairedAt: device.pairedAt,
      lastUsedAt: device.lastUsedAt,
      current: device.id === current,
    }))
    return c.json(devices)
  })

  app.get('/notice', (c) => {
    const device = c.env.device as Device
    return c.json({ accepted: acceptedNoticeVersion(db, device.id) } satisfies NoticeState)
  })

  app.post('/notice', async (c) => {
    const body = NoticeBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: copyOf(appCopy).badNoticeVersion }, 400)
    const device = c.env.device as Device
    acceptNotice(db, device.id, body.data.version)
    return c.json({ accepted: body.data.version } satisfies NoticeState)
  })

  app.get('/onboarding', async (c) => {
    if (!onboarding) return c.json({ error: copyOf(appCopy).noOnboarding }, 404)
    return c.json(await onboarding.report())
  })

  app.post('/onboarding/seen', (c) => {
    onboarding?.markSeen()
    return c.json({ ok: true })
  })

  mountUpdateRoutes(app, updates)
  mountLocalServiceRoutes(app, localService)
  mountRemoteRoutes(app, remote)
  mountAssetsRelayRoutes(app, remote?.grantee ?? null)

  app.put('/reachability/https', async (c) => {
    if (!changePort) return c.json({ error: copyOf(appCopy).noPairingLinks }, 404)
    const body = z.strictObject({ port: httpsPort, expected: httpsPort }).safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(tailnetCopy).invalid }, 400)
    return c.json(await changePort(body.data.port, body.data.expected))
  })

  app.get('/reachability', (c) => {
    if (!reachability) return c.json({ error: copyOf(appCopy).noPairingLinks }, 404)
    return c.json(reachability())
  })

  app.post('/devices/pair', (c) => {
    if (!reachability) return c.json({ error: copyOf(appCopy).noPairingLinks }, 404)
    const { code, expiresAt } = issuePairingCode(db)
    return c.json(pairingOffer(reachability(), code, expiresAt))
  })

  app.post('/devices/:id/revoke', (c) => {
    const id = c.req.param('id')
    if (!revokeDevice(db, id)) return c.json({ error: copyOf(appCopy).noDevice }, 404)
    setImmediate(() => connections.disconnect(id))
    return c.json({ ok: true })
  })

  app.get('/settings', (c) =>
    c.json({
      ...settings.snapshot(),
      ...(codexLocal ? { canSelectCodexLocal: c.env?.onHost === true } : {}),
      canManageLocalService: c.env?.onHost === true && localService !== null,
    }),
  )

  const instructionsView = (language: string | undefined) =>
    agentInstructionsView(
      panelWindows(host.plugins.map((plugin) => plugin.manifest)),
      readAgentSources(host.plugins, removedSkills(db)),
      parseLanguage(language) ?? ambientLanguage(),
    )

  app.get('/agent-instructions', (c) => c.json(instructionsView(c.req.query('language'))))

  app.post('/agent-skills/:plugin/:name/:action{remove|restore}', (c) => {
    const { plugin, name, action } = c.req.param()
    const known = readAgentSources(host.plugins).some(
      (source) => source.plugin === plugin && source.skills.some((skill) => skill.name === name),
    )
    if (!known) return c.json({ error: copyOf(appCopy).noSkill }, 404)
    if (action === 'remove') removeSkill(db, plugin, name)
    else restoreSkill(db, plugin, name)
    return c.json(instructionsView(c.req.query('language')))
  })

  const isProviderSwitch = (key: string) => PROVIDER_IDS.some((id) => providerSettingKey(id, 'enabled') === key)
  const localRuntime = new Set(
    ['binaryPath', 'homePath', 'launchArgs', 'environment'].map((name) => `providers.codex.${name}`),
  )
  app.post('/settings/:key', async (c) => {
    const body = SettingBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noValue }, 400)
    const key = c.req.param('key')
    if (codexLocal && !c.env?.onHost && localRuntime.has(key))
      return c.json({ error: copyOf(codexCopy).localOnly }, 403)
    if (isProviderSwitch(key) && (typeof settings.get(key) !== 'boolean' || typeof body.data.value !== 'boolean')) {
      return c.json({ error: copyOf(appCopy).providerChanged }, 409)
    }
    const { value, revisions, attempt } = body.data
    try {
      if (revisions && settings.outdated(key, revisions))
        return c.json({
          ok: false,
          error: copyOf(appCopy).settingChanged,
          setting: settings.info(key),
        } satisfies SettingResponse)
      return c.json({ ok: true, setting: settings.set(key, value, attempt) } satisfies SettingResponse)
    } catch (error) {
      if (!(error instanceof SettingError) || error.status !== 400) throw error
      return c.json({ ok: false, error: error.message } satisfies SettingResponse)
    }
  })

  app.post('/language/claim', async (c) => {
    const body = LanguageClaimBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noValue }, 400)
    return c.json({ ok: true, setting: claimLanguage(settings, body.data.language) } satisfies SettingResponse)
  })

  app.post('/settings/:key/reset', (c) => {
    const key = c.req.param('key')
    if (codexLocal && !c.env?.onHost && localRuntime.has(key))
      return c.json({ error: copyOf(codexCopy).localOnly }, 403)
    if (isProviderSwitch(key)) return c.json({ error: copyOf(appCopy).providerChanged }, 409)
    return c.json({ ok: true, setting: settings.reset(key) } satisfies SettingResponse)
  })

  app.post('/settings/:key/restart', (c) =>
    c.json({ restarted: settings.restart(c.req.param('key')) } satisfies SettingRestartResponse),
  )

  app.get('/storage', (c) => {
    if (!storage) return c.json({ error: copyOf(appCopy).noStorage }, 404)
    return c.json(storage.status())
  })

  app.post('/storage', async (c) => {
    if (!storage) return c.json({ error: copyOf(appCopy).noStorage }, 404)
    const body = StorageBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json((await storage.change(body.data.dir)) satisfies StorageChangeResponse)
  })

  app.post('/storage/plan', async (c) => {
    if (!storage) return c.json({ error: copyOf(appCopy).noStorage }, 404)
    const body = StorageBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json((await storage.plan(body.data.dir)) satisfies StoragePlanResponse)
  })

  app.post('/storage/wait', async (c) => {
    if (!storage) return c.json({ error: copyOf(appCopy).noStorage }, 404)
    const body = StorageWaitBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json({ ok: storage.decide(body.data.wait) })
  })

  app.post('/storage/old/remove', async (c) => {
    if (!storage) return c.json({ error: copyOf(appCopy).noStorage }, 404)
    const body = StorageBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json((await storage.removeOld(body.data.dir)) satisfies StorageOldResponse)
  })

  const remoteSummaries = () => remoteThreads?.summaries(remote?.grantee.projects() ?? []) ?? []
  const isRemoteProject = (id: string) => remoteThreads?.owns(id) === true

  app.get('/projects', (c) =>
    c.json({
      projects: [...projects.list(), ...remoteSummaries()],
      home,
      newProjectsDir: settings.get<string>(CONSOLE_SETTINGS.newProjectsDir),
    } satisfies ProjectList),
  )

  app.post('/projects', async (c) => {
    const body = AddProjectBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noEnginePath }, 400)
    try {
      return c.json({ ok: true, ...projects.add(body.data.path) } satisfies AddProjectResponse)
    } catch (error) {
      return c.json({ ok: false, error: userError(error) } satisfies AddProjectResponse)
    }
  })

  app.post('/projects/:id/remove', async (c) => {
    const id = c.req.param('id')
    projects.remove(id)
    remote?.grantor.projectsChanged()
    forgetFiles(id)
    await host.stopProject(id, copyOf(appCopy).projectRemoved)
    await host.notify({ type: PROJECT_REMOVED_EVENT, projectId: id as ProjectId })
    return c.json({ ok: true })
  })

  app.get('/projects/:id/delete', async (c) => {
    if (!deletion)
      return c.json({ ok: false, error: copyOf(appCopy).noDeletion } satisfies ProjectDeletePreviewResponse)
    try {
      const preview = await deletion.preview(c.req.param('id'))
      return c.json({ ok: true, preview } satisfies ProjectDeletePreviewResponse)
    } catch (error) {
      return c.json({ ok: false, error: userError(error) } satisfies ProjectDeletePreviewResponse)
    }
  })

  app.post('/projects/:id/delete', async (c) => {
    const body = DeleteProjectBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).needName }, 400)
    if (!deletion)
      return c.json({ ok: false, error: copyOf(appCopy).noDeletion, busy: [] } satisfies DeleteProjectResponse)
    try {
      const result = await deletion.delete(c.req.param('id'), body.data.confirm)
      if (result.ok) {
        remote?.grantor.projectsChanged()
        forgetFiles(c.req.param('id'))
      }
      return c.json(result satisfies DeleteProjectResponse)
    } catch (error) {
      return c.json({ ok: false, error: userError(error), busy: [] } satisfies DeleteProjectResponse)
    }
  })

  app.post('/projects/:id/delete/retry', async (c) => {
    if (!deletion)
      return c.json({ ok: false, error: copyOf(appCopy).noDeletion, busy: [] } satisfies DeleteProjectResponse)
    try {
      return c.json((await deletion.retry(c.req.param('id'))) satisfies DeleteProjectResponse)
    } catch (error) {
      return c.json({ ok: false, error: userError(error), busy: [] } satisfies DeleteProjectResponse)
    }
  })

  app.get('/browse', (c) => c.json(browseDirectory(c.req.query('path') ?? '~/', home)))

  const nativeHere = (host: string | undefined) => Boolean(nativePicker) && isLoopbackHost(host)

  app.get('/browse/places', (c) =>
    c.json({
      platform: HOST_PLATFORM,
      home,
      places: browsePlaces(home),
      native: nativeHere(c.req.header('host')),
    } satisfies BrowsePlacesResponse),
  )

  app.post('/browse/check', async (c) => {
    const body = BrowseCheckBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json(
      checkDirectory(body.data.path, body.data.purpose, {
        home,
        storageProblem: storage ? (dir) => storage.placeProblem(dir) : undefined,
      }) satisfies DirectoryCheckResponse,
    )
  })

  app.post('/browse/mkdir', async (c) => {
    const body = MakeDirectoryBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noDir }, 400)
    return c.json(makeDirectory(body.data.parent, body.data.name, home) satisfies MakeDirectoryResponse)
  })

  app.post('/browse/native', async (c) => {
    if (!nativePicker || !nativeHere(c.req.header('host'))) {
      return c.json({ ok: false, error: copyOf(browseCopy).nativeUnavailable } satisfies NativePickResponse, 403)
    }
    const body = NativePickBody.safeParse(await readBody(c))
    const start = expandedStart(body.success ? body.data.start : undefined, home)
    const result = await nativePicker.pick(start, copyOf(browseCopy).nativeTitle)
    if (result.ok) return c.json(result satisfies NativePickResponse)
    return c.json({
      ok: false,
      error: result.busy ? copyOf(browseCopy).nativeBusy : copyOf(browseCopy).nativeFailed(result.error),
    } satisfies NativePickResponse)
  })

  app.get('/projects/new', (c) => c.json(creator.info()))

  const creationFailed = (error: unknown) =>
    ({ ok: false, error: userError(error), cleanup: null, step: null, retry: null }) satisfies CreateProjectResponse

  app.post('/projects/new', async (c) => {
    const body = CreateProjectBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).needNewProject }, 400)
    try {
      return c.json((await creator.create(body.data)) satisfies CreateProjectResponse)
    } catch (error) {
      return c.json(creationFailed(error))
    }
  })

  app.post('/projects/new/retry', async (c) => {
    const body = RetryCreationBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noProjectDir }, 400)
    try {
      const { name, dir, id, recover } = body.data
      return c.json((await creator.retry(name, dir, id, recover)) satisfies CreateProjectResponse)
    } catch (error) {
      return c.json(creationFailed(error))
    }
  })

  app.post('/projects/:id/open', (c) => {
    if (isRemoteProject(c.req.param('id'))) {
      const project = conversations.project(c.req.param('id'))
      return c.json({
        project: { id: project.id, name: project.name, dir: '' },
        plugins: [],
      } satisfies OpenProjectResponse)
    }
    const project = projects.open(c.req.param('id'))
    for (const plugin of host.projectPlugins) void host.ensureStarted(project.id, plugin.manifest.id)
    const response: OpenProjectResponse = {
      project: { id: project.id, name: project.name, dir: project.dir },
      plugins: host.list(project.id),
    }
    return c.json(response)
  })

  app.post('/projects/:id/seen', (c) => {
    if (isRemoteProject(c.req.param('id'))) return c.json({ ok: true })
    projects.open(c.req.param('id'))
    return c.json({ ok: true })
  })

  app.get('/projects/:id/files/locate', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const path = c.req.query('path') ?? ''
    if (!path.trim()) return c.json({ error: copyOf(appCopy).noPath }, 400)
    return c.json(locateProjectFile(project.dir, path, home) satisfies LocatedFile)
  })

  app.get('/projects/:id/plugins', (c) => {
    if (isRemoteProject(c.req.param('id'))) return c.json([])
    const project = projects.resolve(c.req.param('id'))
    return c.json(host.list(project.id))
  })

  app.get('/projects/:id/examples', (c) => {
    if (isRemoteProject(c.req.param('id'))) return c.json([])
    const project = projects.resolve(c.req.param('id'))
    return c.json(
      threadExamples(
        host.plugins.map((plugin) => plugin.manifest),
        projectEngineOf(project.dir),
      ),
    )
  })

  app.post('/projects/:id/plugins/:plugin/restart', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const pluginId = c.req.param('plugin')
    if (!host.status(project.id, pluginId)) return c.json({ error: copyOf(appCopy).noPlugin }, 404)
    void host.restart(project.id, pluginId)
    return c.json(host.status(project.id, pluginId))
  })

  app.get('/plugins', (c) => c.json(host.listGlobal()))

  app.post('/plugins/:plugin/open', (c) => {
    const pluginId = c.req.param('plugin')
    if (!host.routable(null, pluginId)) return c.json({ error: copyOf(appCopy).noGlobalPlugin }, 404)
    void host.ensureStarted(null, pluginId)
    return c.json(host.status(null, pluginId))
  })

  app.post('/plugins/:plugin/restart', (c) => {
    const pluginId = c.req.param('plugin')
    if (!host.routable(null, pluginId)) return c.json({ error: copyOf(appCopy).noGlobalPlugin }, 404)
    void host.restart(null, pluginId)
    return c.json(host.status(null, pluginId))
  })

  app.get('/providers', async (c) => {
    const refresh = c.req.query('refresh') === '1'
    const providers = refresh ? await registry.refresh({ refresh }) : await registry.list()
    return c.json({
      providers: visibleProviders(providers, c.env?.onHost),
      defaults: conversations.defaults(),
    } satisfies ProvidersResponse)
  })

  app.post('/providers/:id/:action{add|remove}', async (c) => {
    const id = PROVIDER_IDS.find((id) => id === c.req.param('id'))
    if (!id) return c.json({ error: copyOf(appCopy).noProvider }, 404)
    const add = c.req.param('action') === 'add'
    const body = add ? z.object({ restore: z.boolean(), enabled: z.boolean() }).safeParse(await readBody(c)) : null
    if (body && !body.success) return c.json({ error: copyOf(appCopy).noValue }, 400)
    const key = providerSettingKey(id, 'enabled')
    const current = settings.info(key)
    const restore = current.source === 'stored'
    if (
      add !== (current.value === null) ||
      (body && (body.data.restore !== restore || (!restore && !body.data.enabled)))
    ) {
      return c.json({ error: copyOf(appCopy).providerChanged }, 409)
    }
    return c.json({ ok: true, setting: settings.set(key, body?.data.enabled ?? null) } satisfies SettingResponse)
  })

  app.post('/providers/:id/models', async (c) => {
    const id = PROVIDER_IDS.find((id) => id === c.req.param('id'))
    if (!id) return c.json({ error: copyOf(appCopy).noProvider }, 404)
    const edit = ModelEditBody.safeParse(await readBody(c))
    if (!edit.success) return c.json({ error: copyOf(appCopy).noValue }, 400)
    try {
      return c.json({ ok: true, settings: editProviderModels(settings, id, edit.data) } satisfies ModelEditResponse)
    } catch (error) {
      if (!(error instanceof SettingError) || error.status !== 400) throw error
      return c.json({ ok: false, error: error.message } satisfies ModelEditResponse)
    }
  })

  app.post('/providers/defaults', async (c) => {
    const body = DefaultsBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noPermission }, 400)
    return c.json(conversations.rememberDefaults(body.data))
  })

  if (codexAuth) codexAuthRoutes(app, codexAuth)
  if (codexLocal)
    app.post('/providers/codex/local-login', async (c) => {
      if (!c.env?.onHost) return c.json({ error: copyOf(codexCopy).localOnly }, 403)
      const parsed = z.object({ selected: z.boolean() }).safeParse(await readBody(c))
      if (!parsed.success) return c.json({ error: copyOf(appCopy).noValue }, 400)
      codexLocal.select(parsed.data.selected)
      registry.changed('codex')
      return c.json({ ok: true })
    })

  function checkLocalAccess(onHost: boolean | undefined, id: string | undefined | null) {
    if (!onHost && id && conversations.store.get(id)?.codexLocalOnly)
      throw new ThreadError(409, copyOf(codexCopy).localOnly)
  }

  function source(
    onHost: boolean | undefined,
    requested: boolean | undefined,
    provider: string,
    project: string,
    threadId?: string,
  ) {
    const eligible = provider === 'codex' && !isRemoteProject(project) && !!codexLocal && !!onHost
    const running = threadId && conversations.currentTurn(threadId)
    const expected = eligible && !!(running ? conversations.store.get(threadId)?.codexLocal : codexLocal?.selected)
    if (expected !== !!requested) throw new ThreadError(409, copyOf(codexCopy).localStale)
    return eligible ? expected : undefined
  }

  app.post('/providers/:id/update', async (c) => {
    const id = c.req.param('id')
    if (!(PROVIDER_IDS as readonly string[]).includes(id)) return c.json({ error: copyOf(appCopy).noProvider }, 404)
    return c.json((await registry.update(id as (typeof PROVIDER_IDS)[number])) satisfies UpdateProviderResponse)
  })

  app.get('/threads', (c) =>
    c.json(
      conversations.listAll(new Set([...projects.list(), ...remoteSummaries()].map((project) => project.id)), true),
    ),
  )

  app.get('/projects/:id/threads', (c) => c.json(conversations.listForBrowser(c.req.param('id'))))

  app.get('/threads/:id/last-reply', (c) => {
    const thread = conversations.get(c.req.param('id'))
    conversations.checkAccess(thread)
    const reply = conversations.store.lastReply(thread.id)
    return c.json({ lead: reply === null ? null : firstSentence(reply) || null } satisfies LastReply)
  })

  app.post('/threads/:id/stop', async (c) => {
    const id = c.req.param('id')
    conversations.checkAccess(conversations.get(id))
    checkLocalAccess(c.env?.onHost, id)
    if ((await c.req.arrayBuffer()).byteLength === 0) {
      const current = conversations.get(id)
      if (conversations.checkAccess(current) === 'history' && !conversations.summary(current).stopTarget)
        return c.json({ error: copyOf(conversationsCopy).localHistory }, 409)
      await conversations.stop(id)
    } else {
      const body = StopThreadBody.safeParse(await readBody(c))
      if (!body.success) return c.json({ error: copyOf(appCopy).badStopTarget }, 400)
      await conversations.stop(id, body.data)
    }
    const thread = conversations.get(id)
    conversations.checkAccess(thread)
    return c.json(conversations.summary(thread))
  })

  app.use('/threads/:id/*', async (c, next) => {
    const thread = conversations.store.get(c.req.param('id'))
    if (thread) conversations.checkAccess(thread, true)
    if (c.req.method === 'POST' && !c.req.path.endsWith('/seen')) checkLocalAccess(c.env?.onHost, thread?.id)
    await next()
  })

  app.post('/threads/:id/prediction', async (c) => {
    const body = PredictionBody.safeParse(await readBody(c))
    const id = c.req.param('id')
    if (!body.success || delegatedSession(id)) return c.json({ text: null })
    return c.json({ text: await conversations.prediction(id, body.data.turnId) })
  })

  const withKnownSources = <T extends MessageFieldsBody>(body: T): T =>
    items && body.cards
      ? {
          ...body,
          cards: body.cards.map(({ source, ...card }) =>
            source && (isAssetSource(source) || items.locates(source)) ? { ...card, source } : card,
          ),
        }
      : body

  app.post('/projects/:id/threads', async (c) => {
    const body = CreateThreadBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).needMessage }, 400)
    source(c.env?.onHost, body.data.codexLocal, body.data.provider, c.req.param('id'))
    return c.json(await conversations.create(c.req.param('id'), withKnownSources(body.data)))
  })

  app.post('/hand-offs', async (c) => {
    if (!orchestrator) return c.json({ ok: false, error: copyOf(appCopy).noOrchestrator } satisfies HandOffResponse)
    const body = HandOffBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ ok: false, error: copyOf(appCopy).handOffEmpty } satisfies HandOffResponse, 400)
    const { parentId, projectId, title, text, stoppedNote, audience } = body.data
    checkLocalAccess(c.env?.onHost, parentId)
    if (delegatedSession(parentId) || delegatedProject(projectId)) throw unavailable()
    try {
      const opened = await orchestrator.handOff({
        parentId,
        projectId,
        card: { title, text },
        ...(stoppedNote ? { stoppedNote } : {}),
        ...(audience ? { audience } : {}),
      })
      return c.json({ ok: true, ...opened } satisfies HandOffResponse)
    } catch (error) {
      if (error instanceof OrchestratorError || error instanceof ThreadError)
        return c.json({ ok: false, error: error.message } satisfies HandOffResponse)
      throw error
    }
  })

  app.post('/threads/:id/continue-subtask', async (c) => {
    const body = ContinueSubtaskBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).needMessage }, 400)
    checkLocalAccess(c.env?.onHost, body.data.threadId)
    if (!orchestrator || delegatedSession(body.data.threadId)) throw unavailable()
    try {
      if ('checkOnly' in body.data) {
        const { checkOnly, ...target } = body.data
        orchestrator.checkSubtask(c.req.param('id'), target)
        return c.json({ ok: true })
      }
      return c.json(await orchestrator.continueSubtask(c.req.param('id'), body.data))
    } catch (error) {
      if ('checkOnly' in body.data && error instanceof AwaitingResultError)
        return c.json({ ok: false, waiting: true, error: error.message })
      if (error instanceof OrchestratorError) return c.json({ error: error.message }, 409)
      throw error
    }
  })

  app.post('/threads/:id/messages', async (c) => {
    const body = SendMessageBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).emptyMessage }, 400)
    const { steer, recovery, codexLocal: requested, ...message } = body.data
    const thread = conversations.get(c.req.param('id'))
    checkLocalAccess(c.env?.onHost, thread.id)
    const local = source(c.env?.onHost, requested, thread.provider, thread.projectId, thread.id)
    try {
      const sent = await conversations.send(c.req.param('id'), withKnownSources(message), {
        steer,
        recovery,
        codexLocal: local,
        verifySource: () => {
          checkLocalAccess(c.env?.onHost, thread.id)
          source(c.env?.onHost, requested, thread.provider, thread.projectId, thread.id)
        },
      })
      return c.json(sent satisfies SendMessageResponse)
    } catch (error) {
      if (error instanceof RecoveryBlocked) return c.json({ needsInput: error.message } satisfies SendMessageResponse)
      throw error
    }
  })

  app.get('/threads/:id/transfers', (c) => c.json(transfers?.list(c.req.param('id')) ?? []))

  app.post('/transfers/:id/stop', (c) => {
    const allowed = (threadId: string) => {
      if (delegatedSession(threadId)) return false
      const thread = conversations.store.get(threadId)
      return !!thread && conversations.threadAccess(thread) === 'current'
    }
    return c.json({ ok: transfers?.stop(c.req.param('id'), allowed) ?? false })
  })

  app.post('/threads/:id/settings', async (c) => {
    const body = SettingsBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noTraits }, 400)
    return c.json(await conversations.updateSettings(c.req.param('id'), body.data))
  })

  app.post('/threads/:id/title', async (c) => {
    const body = TitleBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noTitle }, 400)
    return c.json(conversations.rename(c.req.param('id'), body.data.title))
  })

  app.post('/threads/:id/pin', async (c) => {
    const body = PinBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noPinned }, 400)
    return c.json(conversations.pin(c.req.param('id'), body.data.pinned) satisfies ThreadChangeResponse)
  })

  app.post('/threads/:id/seen', async (c) => {
    const body = SeenBody.safeParse((await readBody(c)) ?? {})
    const unseen = body.success ? body.data.unseen === true : false
    return c.json(conversations.seen(c.req.param('id'), unseen) satisfies ThreadChangeResponse)
  })

  app.post('/threads/:id/retitle', async (c) => {
    conversations.get(c.req.param('id'))
    if (!titles) return c.json({ ok: false, error: copyOf(titlesCopy).retitleFailed } satisfies ThreadChangeResponse)
    return c.json((await titles.retitle(c.req.param('id'))) satisfies ThreadChangeResponse)
  })

  app.post('/threads/:id/dismiss', (c) =>
    c.json(conversations.dismiss(c.req.param('id')) satisfies ThreadChangeResponse),
  )

  app.post('/threads/:id/archive', async (c) => {
    const body = ArchiveBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).noArchived }, 400)
    return c.json(conversations.archive(c.req.param('id'), body.data.archived) satisfies ThreadChangeResponse)
  })

  app.get('/threads/:id/delete', async (c) =>
    c.json((await conversations.deletePreview(c.req.param('id'))) satisfies ThreadDeletePreview),
  )

  app.post('/threads/:id/delete', async (c) => {
    const body = DeleteThreadBody.safeParse((await readBody(c)) ?? {})
    const confirmed = body.success ? body.data.confirmed === true : false
    return c.json((await conversations.delete(c.req.param('id'), { confirmed })) satisfies DeleteThreadResponse)
  })

  app.get('/threads/:id/approvals', (c) => {
    const thread = conversations.get(c.req.param('id'))
    return c.json(conversations.pendingApprovals(thread.id))
  })

  app.post('/approvals/:id', async (c) => {
    const body = ApprovalBody.safeParse(await readBody(c))
    if (!body.success) return c.json({ error: copyOf(appCopy).badDecision }, 400)
    const threadId = conversations.approvalThread(c.req.param('id'))
    if (delegatedSession(threadId)) throw unavailable()
    checkLocalAccess(c.env?.onHost, threadId)
    if (threadId) conversations.checkAccess(conversations.get(threadId), true)
    conversations.respond(c.req.param('id'), {
      decision: body.data.decision,
      feedback: body.data.feedback?.trim() || null,
      ...(body.data.answers ? { answers: body.data.answers } : {}),
    })
    return c.json({ ok: true })
  })

  app.get('/turns/:id/diff', async (c) => {
    const path = c.req.query('path')
    if (path === undefined) return c.json(await conversations.turnChanges(c.req.param('id')))
    return c.json(await conversations.turnPatch(c.req.param('id'), path))
  })

  app.post('/turns/:id/undo', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { confirmed?: unknown; keep?: unknown } | null
    const keep = body?.keep
    if (keep !== undefined && !(Array.isArray(keep) && keep.every((path) => typeof path === 'string'))) {
      return c.json({ error: UNDO_KEEP_MESSAGE() }, 400)
    }
    return c.json(await conversations.undo(c.req.param('id'), { confirmed: body?.confirmed === true, keep }))
  })

  app.get('/media/:hash', (c) => {
    const hash = c.req.param('hash')
    if (!isMediaHash(hash)) return c.json({ error: copyOf(appCopy).noImage }, 404)
    const sources = conversations.store.imageReferences(hash)
    const visible = !sources.length || sources.some((thread) => conversations.threadAccess(thread) !== 'hidden')
    const found = visible ? media?.read(hash) : undefined
    if (!found) return c.json({ error: copyOf(appCopy).noImage }, 404)
    return c.body(new Uint8Array(found.bytes), 200, {
      'content-type': found.mimeType,
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    })
  })

  return app
}
