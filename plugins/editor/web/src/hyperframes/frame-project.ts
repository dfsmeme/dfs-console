import { ROOT_ENGINE_DIR } from '@dfs/contracts'
import type { HyperframesInfo, MediaProject } from '../../../shared/api'

export function frameMediaProject(
  slug: string,
  project: Pick<HyperframesInfo, 'id' | 'dir' | 'repoDir'>,
): MediaProject {
  const root = project.dir === ROOT_ENGINE_DIR
  return {
    id: project.id,
    repoDir: project.repoDir,
    remotionDir: root ? project.repoDir : `${project.repoDir.replace(/\/+$/, '')}/${project.dir}`,
    publicDir: root ? '' : project.dir,
    staticPath: `${slug}/static`,
    originalStaticPath: `${slug}/static-orig`,
    repoFilesPath: `${slug}/static-orig`,
    frameDir: project.dir,
  }
}
