import { copyOf } from '@dfs/contracts'
import type { ProjectInfo } from '../../../shared/api'
import { versionHintCopy } from '../copy/editor/version-hint'

export function versionLabel(project: ProjectInfo) {
  return copyOf(versionHintCopy).versions(project.remotion.project ?? null, project.remotion.editor)
}

export function versionHint(project: ProjectInfo) {
  if (!project.remotion.mismatch) return null
  return copyOf(versionHintCopy).maybeMismatch(versionLabel(project))
}
