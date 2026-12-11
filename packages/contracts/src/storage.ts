import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { hasParentSegment, hostPlatform, isAbsoluteHostPath, joinHostPath, withTrailingSeparator } from './host-path.ts'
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
  .refine((value) => isAbsoluteHostPath(value, hostPlatform()) && !hasParentSegment(value, hostPlatform()), {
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

export function localStorageRoot(config: z.infer<typeof LocalStorageConfig>, platform = hostPlatform()) {
  return withTrailingSeparator(joinHostPath(config.dir, config.prefix.slice(0, -1), platform), platform)
}

export const PluginStorageTask = z.object({
  label: z.string().min(1).max(200),
  interruptible: z.boolean(),
})

export type PluginStorageTask = z.infer<typeof PluginStorageTask>

export const PluginStorageState = z.object({
  moving: z.boolean(),
  tasks: z.array(PluginStorageTask).max(100),
})

export type PluginStorageState = z.infer<typeof PluginStorageState>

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
