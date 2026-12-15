import { type FileActionAnswer, type FileActionJob, FileActionRequest, type FileActionState } from '@dfs/contracts'

export interface FileActionSource {
  state(projectId: string, paths: readonly string[]): Promise<FileActionState>
  run(projectId: string, paths: readonly string[]): Promise<FileActionJob>
  progress(projectId: string, job: string): Promise<FileActionJob | null> | FileActionJob | null
  stop(projectId: string, job: string): Promise<FileActionJob | null> | FileActionJob | null
}

export async function answerFileAction(
  source: FileActionSource,
  { projectId, call }: FileActionRequest,
): Promise<FileActionAnswer> {
  const answer: FileActionAnswer = { state: null, job: null, error: null }
  try {
    if (call.action === 'state') return { ...answer, state: await source.state(projectId, call.paths) }
    if (call.action === 'run') return { ...answer, job: await source.run(projectId, call.paths) }
    return { ...answer, job: await source[call.action](projectId, call.job) }
  } catch (error) {
    return { ...answer, error: (error as Error).message }
  }
}

export function fileActionsRoute(sources: Readonly<Record<string, FileActionSource>>) {
  return async (c: { req: { json: () => Promise<unknown> } }): Promise<Response> => {
    const request = FileActionRequest.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return Response.json({ error: 'bad request' }, { status: 400 })
    const { id } = request.data.call
    const source = Object.hasOwn(sources, id) ? sources[id] : undefined
    if (!source) return Response.json({ error: 'unknown action' }, { status: 404 })
    return Response.json(await answerFileAction(source, request.data), { headers: { 'Cache-Control': 'no-store' } })
  }
}
