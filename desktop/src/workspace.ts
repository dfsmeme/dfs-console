import { realpathSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { DataDirLock } from '@dfs/contracts/desktop'
import { desktopExecutable, type LocalConsole, localLock } from '@dfs/contracts/local-console'
import type { ControlReply, LocalWorkspace } from '@dfs/contracts/local-control'

interface WorkspaceChecks {
  workspace: () => Promise<ControlReply<LocalWorkspace>>
  verifyLegacy: (signature: string) => Promise<void>
}

function installation(prefix: string | null) {
  if (typeof prefix !== 'string' || !isAbsolute(prefix)) return null
  try {
    const path = realpathSync.native(prefix)
    const stat = statSync(path, { bigint: true })
    return stat.isDirectory() ? { path, dev: stat.dev, ino: stat.ino } : null
  } catch {
    return null
  }
}

export function workspaceVerifier(target: LocalConsole | undefined, checks: WorkspaceChecks) {
  const selected = installation(target?.prefix ?? null)
  return async (holder: DataDirLock) => {
    if (!target) return null
    const { dataDir, prefix } = target
    const managed = prefix !== null
    if (holder.kind !== (managed ? 'service' : 'desktop')) return null
    if (managed && (!selected || holder.port !== target.port)) return null
    const unchanged = () =>
      isDeepStrictEqual(localLock(dataDir), holder) && (!managed || isDeepStrictEqual(installation(prefix), selected))

    if (managed && holder.instanceId === undefined) {
      try {
        await checks.verifyLegacy(JSON.stringify([holder.pid, holder.port, holder.startedAt]))
      } catch {
        return null
      }
      return unchanged() ? {} : null
    }
    if (!holder.instanceId) return null
    const reply = await checks.workspace()
    if (!reply.ok) return null
    const info = reply.value
    if (!info || info.pid !== holder.pid || info.port !== holder.port || info.instanceId !== holder.instanceId)
      return null
    if (info.executable !== (managed ? null : desktopExecutable())) return null
    if (managed ? !isDeepStrictEqual(installation(info.prefix), selected) : info.prefix !== null) return null
    return unchanged() ? info : null
  }
}
