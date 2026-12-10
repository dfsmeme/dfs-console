import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const PLUGIN_STORAGE_ENV = 'DFS_PLUGIN_STORAGE'

export const StoragePrefix = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}\/$/)
  .brand<'StoragePrefix'>()

export type StoragePrefix = z.infer<typeof StoragePrefix>

const AbsoluteDir = z
  .string()
  .min(1)
  .refine((value) => value.startsWith('/') && !value.split('/').includes('..'), {
    error: () => copyOf(CONTRACTS_COPY).absolutePath,
  })

export const LocalStorageConfig = z.object({
  kind: z.literal('local'),
  dir: AbsoluteDir,
  prefix: StoragePrefix,
})

export const StorageConfig = z.discriminatedUnion('kind', [LocalStorageConfig])

export type StorageConfig = z.infer<typeof StorageConfig>

export const PluginStorage = z.object({
  config: StorageConfig,
  moving: z.boolean(),
})

export type PluginStorage = z.infer<typeof PluginStorage>

export function storagePrefix(pluginId: string): StoragePrefix {
  return StoragePrefix.parse(`${pluginId}/`)
}

export function localStorageRoot(config: z.infer<typeof LocalStorageConfig>) {
  return `${config.dir.replace(/\/+$/, '')}/${config.prefix}`
}

export function parsePluginStorage(raw: unknown): PluginStorage | null {
  const parsed = PluginStorage.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function readPluginStorage(env: Record<string, string | undefined>): PluginStorage | null {
  const raw = env[PLUGIN_STORAGE_ENV]
  if (!raw) return null
  try {
    return parsePluginStorage(JSON.parse(raw))
  } catch {
    return null
  }
}
