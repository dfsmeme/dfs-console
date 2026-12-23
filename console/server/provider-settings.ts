import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { bothOf, copyOf, notAbsolutePath, resolveHostPath } from '@dfs/contracts'
import type { ToolState } from '@dfs/contracts/desktop'
import { findExecutable } from '@dfs/contracts/process'
import { z } from 'zod'
import {
  type CustomModel,
  PROVIDER_IDS,
  PROVIDERS_SECTION,
  type ProviderEnvironmentVariable,
  type ProviderId,
  type ProviderSettingName,
  providerSettingKey,
  type SettingJson,
} from '../shared/api.ts'
import { initialEffort } from '../shared/model-traits.ts'
import {
  editModels,
  MODEL_PREFERENCE_SETTINGS,
  type ModelEdit,
  type ModelPreferences,
} from '../shared/provider-models.ts'
import { tokenizeCliArgs } from './agents/cli-args.ts'
import {
  buildSessionConfig,
  type ClaudeConfig,
  CONFIG_DIR_VARIABLES,
  type CodexConfig,
  expandHomePath,
  PROVIDER_COMMANDS,
  type SessionConfig,
} from './agents/session-config.ts'
import {
  applyClaudeAuth,
  defineClaudeAuthSettings,
  resolveClaudeAuth,
  wireClaudeAuthSettings,
} from './claude-auth-settings.ts'
import { providerSettingsCopy } from './copy/provider-settings.ts'
import { dirProblem, HOST_PLATFORM } from './paths.ts'
import type { SecretStore } from './secrets.ts'
import { type Env, type JsonCheck, SettingError, type SettingStorage, type Settings } from './settings.ts'

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  pi: 'Pi',
}

export const SESSION_SETTING_NAMES: ProviderSettingName[] = [
  'enabled',
  'binaryPath',
  'homePath',
  'launchArgs',
  'environment',
]

export const CODEX_EFFORT_ENV = 'DFS_CONSOLE_CODEX_EFFORT'

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const COMMAND_NAME = /^[A-Za-z0-9._+-]+$/
const ACCENT_COLOR = /^#[0-9a-fA-F]{6}$/
const MODEL_LIST_LIMIT = 500

function unique<T>(values: T[], key: (value: T) => string) {
  const seen = new Set<string>()
  return values.filter((value) => {
    const id = key(value)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export const EnvironmentSchema = z
  .array(
    z
      .object({
        name: z.string().regex(ENV_NAME, { error: () => copyOf(providerSettingsCopy).varName }),
        sensitive: z.boolean(),
        value: z
          .string()
          .max(32_768, { error: () => copyOf(providerSettingsCopy).valueTooLong })
          .optional(),
      })
      .strict(),
  )
  .max(50, { error: () => copyOf(providerSettingsCopy).tooManyVars })
  .superRefine((variables, ctx) => {
    const seen = new Set<string>()
    for (const variable of variables) {
      if (seen.has(variable.name))
        ctx.addIssue({ code: 'custom', message: copyOf(providerSettingsCopy).duplicateVar(variable.name) })
      seen.add(variable.name)
    }
  }) as unknown as z.ZodType<SettingJson>

const ModelIdsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, { error: () => copyOf(providerSettingsCopy).modelIdEmpty })
      .max(200, { error: () => copyOf(providerSettingsCopy).modelIdLong }),
  )
  .max(MODEL_LIST_LIMIT, { error: () => copyOf(providerSettingsCopy).tooManyModels(MODEL_LIST_LIMIT) })
  .transform((ids) => unique(ids, (id) => id)) as unknown as z.ZodType<SettingJson>

const CustomModelsSchema = z
  .array(
    z.object({
      id: z
        .string()
        .trim()
        .min(1, { error: () => copyOf(providerSettingsCopy).modelIdEmpty })
        .max(200, { error: () => copyOf(providerSettingsCopy).modelIdLong }),
      name: z
        .string()
        .trim()
        .max(200, { error: () => copyOf(providerSettingsCopy).nameLong }),
    }),
  )
  .max(100, { error: () => copyOf(providerSettingsCopy).tooManyCustom })
  .transform((models) =>
    unique(
      models.map((model) => ({ id: model.id, name: model.name || model.id })),
      (model) => model.id,
    ),
  ) as unknown as z.ZodType<SettingJson>

export function secretName(provider: ProviderId, variable: string) {
  return `providers.${provider}.environment.${variable}`
}

export function environmentStorage(provider: ProviderId, secrets: SecretStore): SettingStorage {
  return {
    write(value, previous) {
      const next = value as unknown as ProviderEnvironmentVariable[]
      const before = new Map((previous as unknown as ProviderEnvironmentVariable[]).map((entry) => [entry.name, entry]))
      for (const entry of next) {
        if (!entry.sensitive || entry.value) continue
        const kept = before.get(entry.name)?.sensitive && secrets.has(secretName(provider, entry.name))
        if (!kept) throw new SettingError(400, copyOf(providerSettingsCopy).secretNeedsValue(entry.name))
      }
      for (const entry of next) {
        if (entry.sensitive && entry.value) secrets.set(secretName(provider, entry.name), entry.value)
      }
      const keep = new Set(next.filter((entry) => entry.sensitive).map((entry) => entry.name))
      for (const entry of before.values()) {
        if (entry.sensitive && !keep.has(entry.name)) secrets.remove(secretName(provider, entry.name))
      }
      return next.map(
        (entry): SettingJson =>
          entry.sensitive
            ? { name: entry.name, sensitive: true }
            : { name: entry.name, sensitive: false, value: entry.value ?? '' },
      )
    },
    reset(previous) {
      for (const entry of previous as unknown as ProviderEnvironmentVariable[]) {
        if (entry.sensitive) secrets.remove(secretName(provider, entry.name))
      }
    },
    revisions(value) {
      return secrets.revisions(value as unknown as ProviderEnvironmentVariable[], (name) => secretName(provider, name))
    },
  }
}

export function checkCommand(value: string, home = homedir(), platform = HOST_PLATFORM): JsonCheck {
  const text = value.trim()
  const hasDir = platform === 'win32' ? /[\\/:]/.test(text) : text.includes('/')
  if (!hasDir && !text.startsWith('~')) {
    return COMMAND_NAME.test(text)
      ? { ok: true, value: text }
      : { ok: false, error: copyOf(providerSettingsCopy).needCommand }
  }
  const path = resolveHostPath(text, home, platform)
  return path ? { ok: true, value: path } : { ok: false, error: notAbsolutePath(platform) }
}

export function checkConfigDir(value: string, home = homedir(), platform = HOST_PLATFORM): JsonCheck {
  if (!value) return { ok: true, value: '' }
  const dir = resolveHostPath(value, home, platform)
  if (!dir) return { ok: false, error: notAbsolutePath(platform) }
  const problem = dirProblem(dir, { home })
  return problem ? { ok: false, error: problem } : { ok: true, value: dir }
}

export function checkAccentColor(value: string): JsonCheck {
  if (!value) return { ok: true, value: '' }
  return ACCENT_COLOR.test(value)
    ? { ok: true, value: value.toLowerCase() }
    : { ok: false, error: copyOf(providerSettingsCopy).badColor }
}

export function checkAutoCompactWindow(value: string): JsonCheck {
  if (!value) return { ok: true, value: '' }
  const tokens = Number(value.replaceAll(',', ''))
  if (!Number.isInteger(tokens) || tokens < 100_000 || tokens > 1_000_000) {
    return { ok: false, error: copyOf(providerSettingsCopy).badCompact }
  }
  return { ok: true, value: String(tokens) }
}

export interface ProviderSettingsOptions {
  secrets: SecretStore
  home?: string
}

export function defineProviderSettings(settings: Settings, { secrets, home = homedir() }: ProviderSettingsOptions) {
  settings.defineSection({ id: PROVIDERS_SECTION, title: 'Provider', problem: null })
  for (const provider of PROVIDER_IDS) {
    const name = PROVIDER_LABELS[provider]
    const key = (setting: ProviderSettingName) => providerSettingKey(provider, setting)
    const configVariable = CONFIG_DIR_VARIABLES[provider]
    const command = PROVIDER_COMMANDS[provider]
    if (configVariable) {
      settings.define({
        key: key('homePath'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'configDir'),
        input: {
          type: 'string',
          maxLength: 1024,
          placeholder: provider === 'claude' ? '~/.claude' : '~/.codex',
          optional: true,
        },
        path: true,
        pick: 'config',
        defaultValue: '',
        check: (value) => checkConfigDir(String(value), home),
      })
    }
    settings.define(
      {
        key: key('enabled'),
        section: PROVIDERS_SECTION,
        label: {
          zh: copyOf(providerSettingsCopy, 'zh').enable(name),
          en: copyOf(providerSettingsCopy, 'en').enable(name),
        },
        input: { type: 'json', schema: z.boolean().nullable() },
        defaultValue: null,
      },
      {
        key: key('binaryPath'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'executable'),
        input: { type: 'string', maxLength: 1024, placeholder: command },
        path: true,
        defaultValue: command,
        check: (value) => checkCommand(String(value), home),
      },
      {
        key: key('launchArgs'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'args'),
        input: {
          type: 'string',
          maxLength: 2000,
          placeholder: provider === 'claude' ? bothOf(providerSettingsCopy, 'argsPlaceholder') : '',
          optional: true,
        },
        defaultValue: '',
      },
      {
        key: key('environment'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'env'),
        input: { type: 'json', schema: EnvironmentSchema },
        defaultValue: [],
        storage: environmentStorage(provider, secrets),
      },
      {
        key: key('accentColor'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'accent'),
        input: { type: 'string', maxLength: 7, optional: true },
        defaultValue: '',
        check: (value) => checkAccentColor(String(value)),
      },
      {
        key: key('hiddenModels'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'hiddenModels'),
        input: { type: 'json', schema: ModelIdsSchema },
        defaultValue: [],
      },
      {
        key: key('modelOrder'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'modelOrder'),
        input: { type: 'json', schema: ModelIdsSchema },
        defaultValue: [],
      },
      {
        key: key('favoriteModels'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'favorites'),
        input: { type: 'json', schema: ModelIdsSchema },
        defaultValue: [],
      },
      {
        key: key('customModels'),
        section: PROVIDERS_SECTION,
        label: bothOf(providerSettingsCopy, 'customModels'),
        input: { type: 'json', schema: CustomModelsSchema },
        defaultValue: [],
      },
    )
  }
  settings.define(
    {
      key: providerSettingKey('claude', 'autoCompactWindow'),
      section: PROVIDERS_SECTION,
      label: bothOf(providerSettingsCopy, 'compactLimit'),
      input: {
        type: 'string',
        maxLength: 16,
        placeholder: bothOf(providerSettingsCopy, 'compactPlaceholder'),
        optional: true,
      },
      defaultValue: '',
      check: (value) => checkAutoCompactWindow(String(value)),
    },
    {
      key: providerSettingKey('claude', 'updateChannel'),
      section: PROVIDERS_SECTION,
      label: bothOf(providerSettingsCopy, 'channel'),
      input: {
        type: 'enum',
        options: [
          { value: 'latest', label: 'latest' },
          { value: 'stable', label: 'stable' },
        ],
      },
      defaultValue: 'latest',
    },
  )
  defineClaudeAuthSettings(settings, secrets)
}

const EditedModelIds = z.array(z.string().max(200)).max(MODEL_LIST_LIMIT)

export const ModelEditBody: z.ZodType<ModelEdit> = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['favorite', 'hidden']), ids: EditedModelIds, on: z.boolean() }),
  z.object({
    type: z.literal('move'),
    id: z.string(),
    beside: z.string(),
    after: z.boolean(),
    shown: EditedModelIds,
  }),
  z.object({ type: z.enum(['add', 'rename']), id: z.string().trim(), name: z.string() }),
  z.object({ type: z.literal('remove'), id: z.string() }),
])

export function editProviderModels(settings: Settings, provider: ProviderId, edit: ModelEdit) {
  const names = Object.entries(MODEL_PREFERENCE_SETTINGS) as [keyof ModelPreferences, ProviderSettingName][]
  const current = Object.fromEntries(
    names.map(([list, name]) => [list, settings.get(providerSettingKey(provider, name))]),
  ) as unknown as ModelPreferences
  const next = editModels(current, edit)
  if (next === 'exists') throw new SettingError(400, copyOf(providerSettingsCopy).customExists)
  if (next === 'gone') throw new SettingError(400, copyOf(providerSettingsCopy).customGone)
  return settings.setTogether(
    Object.fromEntries(
      names.filter(([list]) => next[list]).map(([list, name]) => [providerSettingKey(provider, name), next[list]]),
    ),
  )
}

export interface ProviderConfigsOptions {
  settings: Settings
  secrets: SecretStore
  env?: Env
  home?: string
}

export class ProviderConfigs {
  readonly #settings: Settings
  readonly #secrets: SecretStore
  readonly #env: Env
  readonly #home: string
  readonly #generations = new Map<ProviderId, number>()

  constructor({ settings, secrets, env = process.env, home = homedir() }: ProviderConfigsOptions) {
    this.#settings = settings
    this.#secrets = secrets
    this.#env = env
    this.#home = home
  }

  #get<T extends SettingJson>(provider: ProviderId, name: ProviderSettingName) {
    return this.#settings.get<T>(providerSettingKey(provider, name))
  }

  enabled(provider: ProviderId) {
    return this.#get<boolean | null>(provider, 'enabled') === true
  }

  accentColor(provider: ProviderId) {
    return this.#get<string>(provider, 'accentColor') || null
  }

  customModels(provider: ProviderId) {
    return this.#get(provider, 'customModels') as unknown as CustomModel[]
  }

  bump(provider: ProviderId) {
    this.#generations.set(provider, (this.#generations.get(provider) ?? 0) + 1)
  }

  #variables(provider: ProviderId) {
    const variables: { name: string; value: string }[] = []
    for (const entry of this.#get(provider, 'environment') as unknown as ProviderEnvironmentVariable[]) {
      const value = entry.sensitive ? this.#secrets.get(secretName(provider, entry.name)) : (entry.value ?? '')
      if (value !== null) variables.push({ name: entry.name, value })
    }
    return variables
  }

  toolState(provider: ProviderId): ToolState {
    const command = PROVIDER_COMMANDS[provider]
    const path = this.#get<string>(provider, 'binaryPath')
    const variables = this.#get(provider, 'environment') as unknown as ProviderEnvironmentVariable[]
    if ((path && path !== command) || variables.some(({ name }) => name.toUpperCase() === 'PATH')) return 'custom'
    if (findExecutable(command, { env: this.#env })) return 'ready'
    return findExecutable(command, { env: this.#env, isExecutable: existsSync }) ? 'permission' : 'missing'
  }

  session(provider: ProviderId): SessionConfig {
    const configDir = CONFIG_DIR_VARIABLES[provider] ? this.#get<string>(provider, 'homePath') : ''
    return buildSessionConfig({
      provider,
      command: this.#get<string>(provider, 'binaryPath') || PROVIDER_COMMANDS[provider],
      configDir: configDir ? expandHomePath(configDir, this.#home) : null,
      launchArgs: tokenizeCliArgs(this.#get<string>(provider, 'launchArgs')),
      variables: this.#variables(provider),
      base: this.#env,
      generation: this.#generations.get(provider) ?? 0,
      home: this.#home,
    })
  }

  claude(): ClaudeConfig {
    const window = this.#get<string>('claude', 'autoCompactWindow')
    const session = this.session('claude')
    const auth = resolveClaudeAuth(this.#settings, this.#secrets)
    return {
      ...session,
      ...applyClaudeAuth(session.env, session.fingerprint, auth),
      autoCompactWindow: window ? Number(window) : null,
      auth: { mode: auth.mode, missing: auth.missing },
    }
  }

  codex(): CodexConfig {
    return this.session('codex')
  }

  initialEffort(provider: ProviderId) {
    return provider === 'codex' ? initialEffort(null, this.#env[CODEX_EFFORT_ENV]) : null
  }
}

export function wireProviderSettings({
  settings,
  changed,
}: {
  settings: Settings
  changed: (provider: ProviderId) => void
}) {
  for (const provider of PROVIDER_IDS) {
    for (const name of SESSION_SETTING_NAMES) {
      if (name === 'homePath' && !CONFIG_DIR_VARIABLES[provider]) continue
      settings.onChange(providerSettingKey(provider, name), () => changed(provider))
    }
  }
  wireClaudeAuthSettings(settings, () => changed('claude'))
}
