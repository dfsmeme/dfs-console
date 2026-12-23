import { createHash } from 'node:crypto'
import { bothOf, copyOf, localized } from '@dfs/contracts'
import { z } from 'zod'
import {
  PROVIDERS_SECTION,
  type ProviderEnvironmentVariable,
  providerSettingKey,
  type SettingJson,
} from '../shared/api.ts'
import {
  CLAUDE_AUTH_CLEARED_VARIABLES,
  CLAUDE_AUTH_LABELS,
  CLAUDE_AUTH_MODES,
  CLAUDE_CREDENTIAL_FIELDS,
  CLAUDE_PROVIDER_SWITCHES,
  type ClaudeAuthMode,
  claudeCredentialField,
  DEFAULT_CLAUDE_AUTH_MODE,
} from '../shared/claude-auth.ts'
import { CLAUDE_SUBSCRIPTION } from '../shared/edition.ts'
import type { ClaudeAuth } from './agents/session-config.ts'
import { claudeAuthSettingsCopy } from './copy/claude-auth-settings.ts'
import type { SecretStore } from './secrets.ts'
import { SettingError, type SettingStorage, type Settings } from './settings.ts'

type Env = Record<string, string | undefined>

export const CLAUDE_AUTH_MODE_KEY = providerSettingKey('claude', 'authMode')
export const CLAUDE_CREDENTIALS_KEY = providerSettingKey('claude', 'credentials')

export const CLAUDE_AUTH_DESCRIPTION = CLAUDE_SUBSCRIPTION ? undefined : bothOf(claudeAuthSettingsCopy, 'releaseNote')

const CredentialsSchema = z
  .array(
    z
      .object({
        name: z.string().refine((name) => claudeCredentialField(name) !== null, {
          error: () => copyOf(claudeAuthSettingsCopy).unknownAuth,
        }),
        sensitive: z.boolean(),
        value: z
          .string()
          .trim()
          .max(8192, { error: () => copyOf(claudeAuthSettingsCopy).tooLong })
          .optional(),
      })
      .strict(),
  )
  .max(20)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>()
    for (const entry of entries) {
      if (seen.has(entry.name))
        ctx.addIssue({ code: 'custom', message: copyOf(claudeAuthSettingsCopy).duplicate(entry.name) })
      seen.add(entry.name)
    }
  }) as unknown as z.ZodType<SettingJson>

export function credentialSecretName(name: string) {
  return `providers.claude.credentials.${name}`
}

function entriesOf(value: SettingJson) {
  return value as unknown as ProviderEnvironmentVariable[]
}

export function credentialsStorage(secrets: SecretStore): SettingStorage {
  return {
    write(value, previous) {
      const before = new Set(
        entriesOf(previous)
          .filter((entry) => claudeCredentialField(entry.name)?.sensitive)
          .map((entry) => entry.name),
      )
      const next = entriesOf(value).filter((entry) => entry.value || claudeCredentialField(entry.name)?.sensitive)
      for (const entry of next) {
        const field = claudeCredentialField(entry.name)
        if (!field?.sensitive || entry.value) continue
        if (!before.has(entry.name) || !secrets.has(credentialSecretName(entry.name))) {
          throw new SettingError(400, copyOf(claudeAuthSettingsCopy).needValue(localized(field.label)))
        }
      }
      for (const entry of next) {
        if (claudeCredentialField(entry.name)?.sensitive && entry.value) {
          secrets.set(credentialSecretName(entry.name), entry.value)
        }
      }
      const kept = new Set(next.map((entry) => entry.name))
      for (const name of before) if (!kept.has(name)) secrets.remove(credentialSecretName(name))
      return next.map(
        (entry): SettingJson =>
          claudeCredentialField(entry.name)?.sensitive
            ? { name: entry.name, sensitive: true }
            : { name: entry.name, sensitive: false, value: entry.value ?? '' },
      )
    },
    reset(previous) {
      for (const entry of entriesOf(previous)) {
        if (claudeCredentialField(entry.name)?.sensitive) secrets.remove(credentialSecretName(entry.name))
      }
    },
    revisions(value) {
      return secrets.revisions(entriesOf(value), credentialSecretName)
    },
  }
}

export function defineClaudeAuthSettings(settings: Settings, secrets: SecretStore) {
  settings.define(
    {
      key: CLAUDE_AUTH_MODE_KEY,
      section: PROVIDERS_SECTION,
      label: bothOf(claudeAuthSettingsCopy, 'authMode'),
      ...(CLAUDE_AUTH_DESCRIPTION ? { description: CLAUDE_AUTH_DESCRIPTION } : {}),
      input: {
        type: 'enum',
        options: CLAUDE_AUTH_MODES.map((mode) => ({ value: mode, label: CLAUDE_AUTH_LABELS[mode] })),
      },
      defaultValue: DEFAULT_CLAUDE_AUTH_MODE,
    },
    {
      key: CLAUDE_CREDENTIALS_KEY,
      section: PROVIDERS_SECTION,
      label: bothOf(claudeAuthSettingsCopy, 'authCredentials'),
      input: { type: 'json', schema: CredentialsSchema },
      defaultValue: [],
      storage: credentialsStorage(secrets),
    },
  )
}

export function wireClaudeAuthSettings(settings: Settings, changed: () => void) {
  settings.onChange(CLAUDE_AUTH_MODE_KEY, changed)
  settings.onChange(CLAUDE_CREDENTIALS_KEY, changed)
}

export interface ResolvedClaudeAuth extends ClaudeAuth {
  variables: Record<string, string>
}

export function resolveClaudeAuth(settings: Settings, secrets: SecretStore): ResolvedClaudeAuth {
  const stored = settings.get<string>(CLAUDE_AUTH_MODE_KEY) as ClaudeAuthMode
  const mode = CLAUDE_AUTH_MODES.includes(stored) ? stored : DEFAULT_CLAUDE_AUTH_MODE
  if (mode === 'login') return { mode, missing: [], variables: {} }
  const entries = new Map(entriesOf(settings.get(CLAUDE_CREDENTIALS_KEY)).map((entry) => [entry.name, entry]))
  const variables: Record<string, string> = {}
  const missing: string[] = []
  for (const field of CLAUDE_CREDENTIAL_FIELDS[mode]) {
    const entry = entries.get(field.name)
    const value = field.sensitive
      ? entry
        ? secrets.get(credentialSecretName(field.name))
        : null
      : (entry?.value ?? null)
    if (value) variables[field.name] = value
    else if (field.required) missing.push(localized(field.label))
  }
  const providerSwitch = CLAUDE_PROVIDER_SWITCHES[mode]
  if (providerSwitch) variables[providerSwitch] = '1'
  return { mode, missing, variables }
}

export function applyClaudeAuth(env: Env, fingerprint: string, auth: ResolvedClaudeAuth) {
  if (auth.mode === 'login') return { env, fingerprint }
  const next: Env = { ...env }
  for (const name of CLAUDE_AUTH_CLEARED_VARIABLES) delete next[name]
  Object.assign(next, auth.variables)
  const combined = createHash('sha256')
    .update(fingerprint)
    .update(JSON.stringify({ mode: auth.mode, variables: Object.entries(auth.variables).sort() }))
    .digest('hex')
  return { env: next, fingerprint: combined }
}
