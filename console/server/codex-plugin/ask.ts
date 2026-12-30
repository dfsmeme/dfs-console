import { copyOf } from '@dfs/contracts'
import { z } from 'zod'
import { codexToolsText } from '../agent-text/codex-plugin/tools.ts'
import { ACCESS_SCOPES, type AccessScope, covers } from './allowed.ts'
import type { ToolContext } from './tool-module.ts'
import type { CodexProject, ProjectAccess } from './tools.ts'

const LINK_CHOICES = ['keep', 'share'] as const
const Answer = z.object({
  project: z.string().optional(),
  access: z.enum(ACCESS_SCOPES),
  library: z.boolean().default(false),
})

export type Refusal = 'declined' | 'unsupported'

const say = () => copyOf(codexToolsText)

function wider(a: AccessScope, b: AccessScope | undefined) {
  return b && covers(b, a) ? b : a
}

export function enough(granted: ProjectAccess | null | undefined, wanted: ProjectAccess) {
  return !!granted && covers(granted.scope, wanted.scope) && (granted.library || !wanted.library)
}

export async function askAccess(
  ask: ToolContext['ask'],
  projects: readonly CodexProject[],
  chosen: CodexProject | undefined,
  wanted: ProjectAccess,
  leaving: string | null = null,
): Promise<Refusal | { project: CodexProject; access: ProjectAccess }> {
  const copy = say()
  const scope = copy.scopes[wanted.scope]
  const answer = await ask({
    message: [
      chosen ? copy.askOne(chosen.name, scope) : copy.askAny(scope),
      ...(leaving && wanted.scope !== 'read' ? [copy.askLeave(leaving)] : []),
    ].join('\n'),
    requestedSchema: {
      type: 'object',
      properties: {
        ...(chosen
          ? {}
          : {
              project: {
                type: 'string' as const,
                title: copy.fieldProject,
                oneOf: projects.map(({ id, name }) => ({ const: id, title: name })),
              },
            }),
        access: {
          type: 'string',
          title: copy.fieldAccess,
          oneOf: ACCESS_SCOPES.map((scope) => ({ const: scope, title: copy.scopes[scope] })),
          default: wider(wanted.scope, chosen?.access?.scope),
        },
        library: {
          type: 'boolean',
          title: copy.fieldLibrary,
          default: wanted.library || chosen?.access?.library === true,
        },
      },
      required: [...(chosen ? [] : ['project']), 'access'],
    },
  })
  if (!answer) return 'unsupported'
  if (answer.action !== 'accept') return 'declined'
  const { project = chosen?.id ?? '', access, library } = Answer.parse(answer.content ?? {})
  const granted = projects.find(({ id }) => id === project)
  if (!granted) throw new Error(copy.noProject(project))
  return { project: granted, access: { scope: access, library } }
}

export async function askLink(ask: ToolContext['ask']): Promise<Refusal | null> {
  const copy = say()
  const answer = await ask({
    message: copy.askLink,
    requestedSchema: {
      type: 'object',
      properties: {
        link: {
          type: 'string',
          title: copy.fieldLink,
          oneOf: LINK_CHOICES.map((choice) => ({ const: choice, title: copy.links[choice] })),
        },
      },
      required: ['link'],
    },
  })
  if (!answer) return 'unsupported'
  return answer.action === 'accept' && answer.content?.link === 'share' ? null : 'declined'
}
