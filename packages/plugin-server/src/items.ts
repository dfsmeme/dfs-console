import {
  findItems,
  HOST_ITEMS_CHANGED_PATH,
  type ItemCard,
  type ItemCited,
  type ItemKindEntries,
  type ItemRef,
  type ItemsFound,
  ItemsRequest,
  type ItemsResolved,
  type ItemUse,
  ItemUsesRequest,
  PLUGIN_TOKEN_HEADER,
  type ProjectItem,
} from '@dfs/contracts'

export interface ItemsSource {
  kinds: (projectId: string) => Promise<ItemKindEntries[]> | ItemKindEntries[]
  resolve?: (refs: readonly ItemRef[], projectId: string) => Promise<ProjectItem[]> | ProjectItem[]
  card: (ref: ItemRef, projectId: string) => Promise<ItemCard | null> | ItemCard | null
}

export async function answerItems(
  source: ItemsSource,
  request: ItemsRequest,
): Promise<ItemsFound | ItemsResolved | ItemCited> {
  const { projectId } = request
  if (request.action === 'cite') return { card: await source.card(request.ref, projectId) }
  if (request.action === 'find') return findItems(await source.kinds(projectId), request)
  if (source.resolve) return { items: await source.resolve(request.refs, projectId) }
  const kinds = new Map((await source.kinds(projectId)).map((kind) => [kind.id, kind.entries]))
  return {
    items: request.refs.flatMap((ref) => kinds.get(ref.kind)?.find((entry) => entry.item.id === ref.id)?.item ?? []),
  }
}

export type UsesSource = (kind: string, ids: ReadonlySet<string>) => Promise<ItemUse[]> | ItemUse[]

export function itemUsesRoute(uses: UsesSource) {
  return async (c: { req: { json: () => Promise<unknown> } }): Promise<Response> => {
    const request = ItemUsesRequest.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return Response.json({ error: 'bad request' }, { status: 400 })
    const { kind, ids } = request.data
    return Response.json({ uses: await uses(kind, new Set(ids)) }, { headers: { 'Cache-Control': 'no-store' } })
  }
}

export function itemsRoute(source: ItemsSource) {
  return async (c: { req: { json: () => Promise<unknown> } }): Promise<Response> => {
    const request = ItemsRequest.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return Response.json({ error: 'bad request' }, { status: 400 })
    return Response.json(await answerItems(source, request.data), { headers: { 'Cache-Control': 'no-store' } })
  }
}

export const ITEMS_NOTICE_MS = 200

export interface ItemsNoticeOptions {
  hostUrl: string | null
  token: string | null
  projectId: string | null
  fetch?: typeof fetch
  delayMs?: number
}

export function itemsNotice({
  hostUrl,
  token,
  projectId,
  fetch: call = fetch,
  delayMs = ITEMS_NOTICE_MS,
}: ItemsNoticeOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null
  return () => {
    if (!hostUrl || !token || timer) return
    timer = setTimeout(() => {
      timer = null
      void call(`${hostUrl}${HOST_ITEMS_CHANGED_PATH}`, {
        method: 'POST',
        headers: { [PLUGIN_TOKEN_HEADER]: token, 'content-type': 'application/json' },
        body: JSON.stringify({ projectId }),
        signal: AbortSignal.timeout(5000),
      })
        .then((res) => res.body?.cancel())
        .catch(() => {})
    }, delayMs)
    timer.unref?.()
  }
}
