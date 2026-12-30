import type { Language } from '@dfs/contracts'
import { z } from 'zod'
import { projectLabel } from '../../shared/project-title.ts'
import type { ControlAction } from '../control-socket.ts'
import type { Database } from '../db.ts'
import { type EmbedCodes, embedUrl } from '../embed.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import { pairingUrl } from '../pairing-links.ts'
import { panelActions } from './panel.ts'
import type { PanelSource } from './plugin-link.ts'

export const WORKBENCH_ACTION = 'codex-workbench'
export const WORKBENCH_LINK_ACTION = 'codex-link'
export const WORKBENCH_PROJECTS_LIMIT = 50

export interface WorkbenchState {
  name: string
  language: Language
  embedOrigin: string | null
  projects: { id: string; name: string }[]
}

export const WorkbenchPath = z
  .string()
  .max(2000)
  .regex(/^\/(?![/\\])[^\s\\]*$/)

const LinkBody = z.object({ kind: z.enum(['embed', 'browser']), path: WorkbenchPath.default('/') })

export interface WorkbenchSource {
  db: Database
  embedCodes: Pick<EmbedCodes, 'issue'>
  localOrigin: string
  embedOrigin: () => string | null
  host: PanelSource['host']
  name: () => string
  language: () => Language
  projects: () => { id: string; name: string; title: string | null }[]
}

export function httpsOrigin(url: string | null) {
  if (!url) return null
  const { protocol, origin } = new URL(url)
  return protocol === 'https:' ? origin : null
}

export function workbenchActions(source: WorkbenchSource): Record<string, ControlAction> {
  return {
    ...panelActions(source),
    [WORKBENCH_ACTION]: (): WorkbenchState => ({
      name: source.name(),
      language: source.language(),
      embedOrigin: source.embedOrigin(),
      projects: source
        .projects()
        .slice(0, WORKBENCH_PROJECTS_LIMIT)
        .map((project) => ({ id: project.id, name: projectLabel(project) })),
    }),
    [WORKBENCH_LINK_ACTION]: (body) => {
      const { kind, path } = LinkBody.parse(body)
      if (kind === 'browser') return { url: pairingUrl(source.localOrigin, issuePairingCode(source.db).code, path) }
      const origin = source.embedOrigin()
      return { url: origin && embedUrl(origin, source.embedCodes.issue(), path) }
    },
  }
}
