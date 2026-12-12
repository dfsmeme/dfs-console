import { copyOf } from '@dfs/contracts'
import { checkpointsCopy } from '../copy/checkpoints/checkpoints.ts'
import { GitError, GitSpawnError } from './git.ts'

export function checkpointHint(error: unknown): string | null {
  const copy = copyOf(checkpointsCopy)
  if (error instanceof GitSpawnError) return error.reason === 'no-git' ? copy.installGit : null
  if (!(error instanceof GitError)) return null
  const lock = /Unable to create '([^']+\.lock)'/.exec(error.stderr)
  if (lock) return copy.removeLock(lock[1] as string)
  const repo = /'([^']+)' does not have a commit checked out/.exec(error.stderr)
  if (repo) return copy.uncommittedRepo(repo[1] as string)
  const unreadable = /open\("([^"]+)"\)/.exec(error.stderr) ?? /unable to index file '([^']+)'/.exec(error.stderr)
  if (unreadable) return copy.unreadable(unreadable[1] as string)
  return null
}
