import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { REF_KINDS, RefDropped, ViewDragEnded, ViewDragStarted } from './drag-ref.ts'
import { copyOf } from './i18n.ts'
import { ProjectId } from './ids.ts'
import { ToolAudience } from './tool-audience.ts'

export const HOST_CONTEXT_CHANGED = 'ui/notifications/host-context-changed'
export const COMPOSE_SENT = 'ui/notifications/compose-sent'
export const VIEW_MESSAGE = 'ui/message'
export const VIEW_COMPOSE = 'ui/compose'
export const VIEW_UPDATE_MODEL_CONTEXT = 'ui/update-model-context'
export const VIEW_OPEN = 'ui/open-view'
export const VIEW_OPEN_LINK = 'ui/open-link'
export const VIEW_DELEGATE = 'ui/delegate'
export const VIEW_CREATE_PROJECT = 'ui/create-project'
export const VIEW_PICK_DIRECTORY = 'ui/pick-directory'
export const VIEW_SIZE_CHANGED = 'ui/notifications/size-changed'
export const VIEW_PARAMS_QUERY = 'view'
export const VIEW_PARAMS_LIMIT = 8
export const VIEW_PARAMS = 'ui/notifications/view-params'
export const MODEL_CONTEXT_SENT = 'ui/notifications/model-context-sent'
export const VIEW_MODAL_CHANGED = 'ui/notifications/modal-changed'
export const MODAL_DISMISS = 'ui/notifications/modal-dismiss'
export const VIEW_VISIBILITY = 'ui/notifications/visibility-changed'
export const CITE = 'ui/notifications/cite'
export const CITATION_AVAILABILITY = 'ui/notifications/citation-availability'
export const VIEW_WINDOW_BAR = 'ui/notifications/window-bar'
export const VIEW_PAGE_ACTIONS = 'ui/notifications/page-actions'
export const VIEW_PARAMS_CHANGED = 'ui/notifications/view-params-changed'
export const VIEW_SELECTION = 'ui/notifications/selection-changed'
export const PAGE_ACTION = 'ui/notifications/page-action'
export const VIEW_CLOSE = 'ui/notifications/request-teardown'
export const PAGE_ACTION_LIMIT = 4
export const PAGE_ACTION_LABEL_LIMIT = 20
export const VIEW_TAB_TITLE_LIMIT = 200
export const MODEL_CONTEXT_TEXT_LIMIT = 20_000
export const MODEL_CONTEXT_SUMMARY_LIMIT = 200
export const COMPOSE_TEXT_LIMIT = 20_000
export const COMPOSE_TITLE_LIMIT = 200
export const DELEGATE_NOTE_LIMIT = 500

const NAME_LIMIT = 200
const PATH_LIMIT = 1000

export const ViewTheme = z.enum(['light', 'dark'])

export type ViewTheme = z.infer<typeof ViewTheme>

export const ViewLayout = z.enum(['desktop', 'mobile'])

export type ViewLayout = z.infer<typeof ViewLayout>

const InsetLength = z.number().min(0).max(10_000)

export const SafeAreaInsets = z.object({
  top: InsetLength,
  right: InsetLength,
  bottom: InsetLength,
  left: InsetLength,
})

export type SafeAreaInsets = z.infer<typeof SafeAreaInsets>

export const NO_SAFE_AREA_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export const HostContextChanged = z.object({
  method: z.literal(HOST_CONTEXT_CHANGED),
  params: z.object({
    theme: ViewTheme,
    layout: ViewLayout.optional(),
    windowBar: z.object({ left: InsetLength, right: InsetLength, height: InsetLength }).optional(),
    safeAreaInsets: SafeAreaInsets.optional(),
    locale: z.string().min(1).max(35).optional(),
  }),
})

export type HostContextChanged = z.infer<typeof HostContextChanged>

export const ComposeSent = z.object({
  method: z.literal(COMPOSE_SENT),
  params: z.object({ handoff: z.string().min(1).max(100), threadId: z.string().min(1) }),
})

export type ComposeSent = z.infer<typeof ComposeSent>

const StructuredContent = z.record(z.string(), z.unknown())

const ViewParamName = z.string().regex(/^[a-z][a-zA-Z0-9]{0,31}$/)

export const ViewParams = z
  .record(ViewParamName, z.string().max(PATH_LIMIT))
  .refine((value) => Object.keys(value).length <= VIEW_PARAMS_LIMIT, {
    error: () => copyOf(CONTRACTS_COPY).viewParamsLimit(VIEW_PARAMS_LIMIT),
  })

export type ViewParams = z.infer<typeof ViewParams>

export const ViewParamsSent = z.object({
  method: z.literal(VIEW_PARAMS),
  params: z.object({ params: ViewParams }),
})

export type ViewParamsSent = z.infer<typeof ViewParamsSent>

const SourceWindow = z.string().regex(/^[a-z][a-z0-9-]{0,31}(?:\.[a-z][a-z0-9-]{0,31})?$/)

export const CitationSource = z.strictObject({
  window: SourceWindow,
  params: ViewParams.refine((params) => Object.keys(params).length > 0),
})

export type CitationSource = z.infer<typeof CitationSource>

export const CardPreview = z.strictObject({
  icon: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  thumb: z
    .string()
    .max(2000)
    .regex(/^\/(?![/\\])(?!.*(?:^|[/?#])\.\.(?:[/?#]|$))/)
    .optional(),
})

export type CardPreview = z.infer<typeof CardPreview>

export const ModelContextSent = z.object({
  method: z.literal(MODEL_CONTEXT_SENT),
  params: z.object({ threadId: z.string().min(1), structuredContent: StructuredContent.optional() }),
})

export type ModelContextSent = z.infer<typeof ModelContextSent>

export const ModalDismissReason = z.enum(['outside', 'escape'])

export type ModalDismissReason = z.infer<typeof ModalDismissReason>

export const ModalDismiss = z.object({
  method: z.literal(MODAL_DISMISS),
  params: z.object({ reason: ModalDismissReason }),
})

export type ModalDismiss = z.infer<typeof ModalDismiss>

export const ViewVisibilityChanged = z.object({
  method: z.literal(VIEW_VISIBILITY),
  params: z.object({ visible: z.boolean() }),
})

export type ViewVisibilityChanged = z.infer<typeof ViewVisibilityChanged>

const PageActionId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

export const PageActionClicked = z.object({
  method: z.literal(PAGE_ACTION),
  params: z.object({ id: PageActionId }),
})

export type PageActionClicked = z.infer<typeof PageActionClicked>

export const VIEW_REVIEW = 'ui/review'
export const REVIEW_CHANGED = 'ui/notifications/review-changed'

export const ReviewMark = z.object({
  key: z.string(),
  plugin: z.string(),
  targets: z.array(z.string()),
  text: z.string(),
  capture: z.string().optional(),
})
export type ReviewMark = z.infer<typeof ReviewMark>

export const ReviewChanged = z.object({
  method: z.literal(REVIEW_CHANGED),
  params: z.object({ marks: z.array(ReviewMark) }),
})

export const VIEW_LOCATE_PARAM = 'locate'

const ViewBookmarks = z.object({ sources: z.array(CitationSource) })

export const VIEW_BOOKMARK = 'ui/bookmark'
export const BOOKMARKS_CHANGED = 'ui/notifications/bookmarks-changed'
export const BookmarksChanged = z.object({ method: z.literal(BOOKMARKS_CHANGED), params: ViewBookmarks })

const Registration = z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/)
export const CiteRef = z.object({ registration: Registration, sequence: z.number().int().positive() })

export type CiteRef = z.infer<typeof CiteRef>

export const HostMessage = z.discriminatedUnion('method', [
  z.object({
    method: z.literal(CITE),
    params: CiteRef,
  }),
  ReviewChanged,
  BookmarksChanged,
  HostContextChanged,
  ComposeSent,
  ModelContextSent,
  ViewParamsSent,
  ModalDismiss,
  ViewVisibilityChanged,
  PageActionClicked,
  RefDropped,
])

export type HostMessage = z.infer<typeof HostMessage>

export function parseHostMessage(data: unknown): HostMessage | null {
  const parsed = HostMessage.safeParse(data)
  return parsed.success ? parsed.data : null
}

export const PICK_TEXT_LIMIT = 500
export const PICK_COMPONENT_LIMIT = 32
export const VIEW_IMAGE_LIMIT = 4
export const VIEW_IMAGE_BASE64_LIMIT = 8_000_000
export const VIEW_TEXT_LIMIT = 100_000

export const SourceLocation = z.object({
  file: z.string().min(1).max(PATH_LIMIT),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
})

export type SourceLocation = z.infer<typeof SourceLocation>

export const PickTarget = z.object({
  kind: z.enum(['element', 'component']),
  name: z.string().min(1).max(NAME_LIMIT),
  at: SourceLocation.nullable(),
})

export type PickTarget = z.infer<typeof PickTarget>

export const PickComponent = z.object({
  name: z.string().min(1).max(NAME_LIMIT),
  at: SourceLocation.nullable(),
  returns: SourceLocation.nullable(),
})

export type PickComponent = z.infer<typeof PickComponent>

export const PickBox = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
})

export type PickBox = z.infer<typeof PickBox>

export const PickComposition = z.object({
  id: z.string().min(1).max(NAME_LIMIT),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  durationInFrames: z.number().int().positive(),
})

export type PickComposition = z.infer<typeof PickComposition>

export const PickInfo = z.object({
  composition: PickComposition,
  frame: z.number().int().nonnegative(),
  target: PickTarget,
  components: z.array(PickComponent).max(PICK_COMPONENT_LIMIT),
  text: z.string().max(PICK_TEXT_LIMIT).nullable(),
  box: PickBox.nullable(),
})

export type PickInfo = z.infer<typeof PickInfo>

export const ViewImageType = z.enum(['image/jpeg', 'image/png', 'image/webp'])

export const ViewContent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().max(VIEW_TEXT_LIMIT) }),
  z.object({
    type: z.literal('image'),
    data: z.string().min(1).max(VIEW_IMAGE_BASE64_LIMIT),
    mimeType: ViewImageType,
  }),
])

export type ViewContent = z.infer<typeof ViewContent>

const RequestId = z.union([z.string().min(1).max(100), z.number().int()])

export type RequestId = z.infer<typeof RequestId>

export const ViewUserMessage = z.object({
  role: z.literal('user'),
  content: z
    .array(ViewContent)
    .min(1)
    .max(VIEW_IMAGE_LIMIT + 1),
  pick: PickInfo.nullable().default(null),
})

export type ViewUserMessage = z.infer<typeof ViewUserMessage>

export const ViewMessageRequest = z.object({
  method: z.literal(VIEW_MESSAGE),
  id: RequestId,
  params: ViewUserMessage,
})

export type ViewMessageRequest = z.infer<typeof ViewMessageRequest>

export const COMPOSE_REF_KINDS = [...REF_KINDS, 'motion'] as const
export const COMPOSE_REFS_LIMIT = 200

export const ComposeRef = z.object({ kind: z.enum(COMPOSE_REF_KINDS), id: z.string().min(1).max(200) })

export type ComposeRef = z.infer<typeof ComposeRef>

export const ViewComposeRequest = z.object({
  method: z.literal(VIEW_COMPOSE),
  id: RequestId,
  params: z.object({
    text: z.string().trim().min(1).max(COMPOSE_TEXT_LIMIT),
    title: z.string().trim().min(1).max(COMPOSE_TITLE_LIMIT).optional(),
    images: z
      .array(
        z.object({
          data: z.string().min(1).max(VIEW_IMAGE_BASE64_LIMIT),
          mimeType: ViewImageType,
        }),
      )
      .max(VIEW_IMAGE_LIMIT)
      .optional(),
    pick: PickInfo.nullable().optional(),
    source: CitationSource.optional(),
    preview: CardPreview.optional(),
    handoff: z.string().min(1).max(100).optional(),
    draft: z.string().max(COMPOSE_TEXT_LIMIT).optional(),
    cite: CiteRef.optional(),
    refs: z.array(ComposeRef).max(COMPOSE_REFS_LIMIT).optional(),
  }),
})

export type ViewComposeRequest = z.infer<typeof ViewComposeRequest>

export const ViewModelContext = z.object({
  content: z
    .array(z.object({ type: z.literal('text'), text: z.string().max(MODEL_CONTEXT_TEXT_LIMIT) }))
    .max(4)
    .default([]),
  structuredContent: StructuredContent.optional(),
  summary: z.string().max(MODEL_CONTEXT_SUMMARY_LIMIT).optional(),
})

export type ViewModelContext = z.infer<typeof ViewModelContext>

export const ViewUpdateModelContextRequest = z.object({
  method: z.literal(VIEW_UPDATE_MODEL_CONTEXT),
  id: RequestId,
  params: ViewModelContext,
})

export type ViewUpdateModelContextRequest = z.infer<typeof ViewUpdateModelContextRequest>

export const ViewOpenRequest = z.object({
  method: z.literal(VIEW_OPEN),
  id: RequestId,
  params: z.object({
    plugin: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    window: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,31}$/)
      .optional(),
    project: z.string().min(1).max(100).nullable().optional(),
    params: ViewParams.optional(),
    title: z.string().trim().min(1).max(VIEW_TAB_TITLE_LIMIT).optional(),
    icon: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,39}$/)
      .optional(),
  }),
})

export type ViewOpenRequest = z.infer<typeof ViewOpenRequest>

export const ViewOpenLinkRequest = z.object({
  method: z.literal(VIEW_OPEN_LINK),
  id: RequestId,
  params: z.object({ url: z.string().min(1).max(PATH_LIMIT) }),
})

export type ViewOpenLinkRequest = z.infer<typeof ViewOpenLinkRequest>

export const ViewDelegateRequest = z.object({
  method: z.literal(VIEW_DELEGATE),
  id: RequestId,
  params: z.object({
    title: z.string().trim().min(1).max(COMPOSE_TITLE_LIMIT),
    text: z.string().trim().min(1).max(COMPOSE_TEXT_LIMIT),
    stoppedNote: z.string().trim().min(1).max(DELEGATE_NOTE_LIMIT).optional(),
    audience: ToolAudience.optional(),
    project: ProjectId.optional(),
  }),
})

export type ViewDelegateRequest = z.infer<typeof ViewDelegateRequest>

export const PickDirectoryPurpose = z.enum(['read', 'write'])

export type PickDirectoryPurpose = z.infer<typeof PickDirectoryPurpose>

export const ViewPickDirectoryRequest = z.object({
  method: z.literal(VIEW_PICK_DIRECTORY),
  id: RequestId,
  params: z.object({
    purpose: PickDirectoryPurpose,
    title: z.string().trim().min(1).max(100).optional(),
    confirmLabel: z.string().trim().min(1).max(20).optional(),
    start: z.string().min(1).max(PATH_LIMIT).optional(),
  }),
})

export type ViewPickDirectoryRequest = z.infer<typeof ViewPickDirectoryRequest>

export const ViewPickDirectoryResult = z.union([
  z.object({ path: z.string().min(1).max(PATH_LIMIT) }),
  z.object({ cancelled: z.literal(true) }),
])

export type ViewPickDirectoryResult = z.infer<typeof ViewPickDirectoryResult>

const ReviewImage = z.object({ data: z.string().min(1).max(VIEW_IMAGE_BASE64_LIMIT), mimeType: ViewImageType })
export const ReviewEntry = ReviewMark.extend({
  key: z.string().min(1).max(100),
  plugin: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  text: z.string().max(COMPOSE_TEXT_LIMIT),
  window: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,31}$/)
    .optional(),
  where: z.string().min(1),
  params: ViewParams,
  group: z.number().int(),
  heading: z.string(),
  order: z.number(),
  cluster: z.string(),
  instructions: z.record(z.string(), z.string()),
  detail: z.string(),
  focused: z.boolean(),
  missing: z.string().optional(),
  image: ReviewImage.optional(),
})
export type ReviewEntry = z.infer<typeof ReviewEntry>

export const ViewReviewRequest = z.object({
  method: z.literal(VIEW_REVIEW),
  id: RequestId,
  params: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('subscribe') }),
    z.object({ kind: z.literal('add'), entries: z.array(ReviewEntry).min(1) }),
    z.object({ kind: z.literal('image'), key: z.string(), image: ReviewImage }),
  ]),
})
export type ViewReviewRequest = z.infer<typeof ViewReviewRequest>
export const ReviewResult = z.object({ count: z.number(), limited: z.boolean() })
export type ReviewResult = z.infer<typeof ReviewResult>

export const ViewBookmarkRequest = z.object({
  method: z.literal(VIEW_BOOKMARK),
  id: RequestId,
  params: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('subscribe') }),
    z.object({ kind: z.literal('set'), source: CitationSource, on: z.boolean() }),
  ]),
})
export type ViewBookmarkRequest = z.infer<typeof ViewBookmarkRequest>
export const ViewBookmarkResult = ViewBookmarks
export type ViewBookmarkResult = z.infer<typeof ViewBookmarkResult>

export const ViewRequest = z.discriminatedUnion('method', [
  ViewBookmarkRequest,
  ViewReviewRequest,
  z.object({ method: z.literal(VIEW_CREATE_PROJECT), id: RequestId, params: z.strictObject({}) }),
  ViewPickDirectoryRequest,
  ViewMessageRequest,
  ViewComposeRequest,
  ViewUpdateModelContextRequest,
  ViewOpenRequest,
  ViewOpenLinkRequest,
  ViewDelegateRequest,
])

export type ViewRequest = z.infer<typeof ViewRequest>

export function parseViewRequest(data: unknown): ViewRequest | null {
  const parsed = ViewRequest.safeParse(data)
  return parsed.success ? parsed.data : null
}

export const ViewModalChanged = z.object({
  method: z.literal(VIEW_MODAL_CHANGED),
  params: z.object({ open: z.boolean() }),
})

export type ViewModalChanged = z.infer<typeof ViewModalChanged>

export const PageActionDot = z.enum(['info', 'success', 'warning', 'error'])

export type PageActionDot = z.infer<typeof PageActionDot>

export const PageAction = z.object({
  id: PageActionId,
  label: z.string().trim().min(1).max(PAGE_ACTION_LABEL_LIMIT),
  icon: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  primary: z.boolean().default(false),
  busy: z.boolean().default(false),
  dot: PageActionDot.nullable().default(null),
  note: z.string().max(NAME_LIMIT).nullable().default(null),
})

export type PageAction = z.infer<typeof PageAction>

export const ViewPageActions = z.object({
  method: z.literal(VIEW_PAGE_ACTIONS),
  params: z.object({
    actions: z
      .array(PageAction)
      .max(PAGE_ACTION_LIMIT)
      .refine((actions) => new Set(actions.map((action) => action.id)).size === actions.length, {
        error: () => copyOf(CONTRACTS_COPY).pageActionRepeated,
      }),
  }),
})

export type ViewPageActions = z.infer<typeof ViewPageActions>

export const VIEW_HEIGHT_LIMIT = 100_000

export const ViewSizeChanged = z.object({
  method: z.literal(VIEW_SIZE_CHANGED),
  params: z.object({
    height: z.number().min(0).max(VIEW_HEIGHT_LIMIT),
    width: z.number().min(0).max(VIEW_HEIGHT_LIMIT).optional(),
  }),
})

export type ViewSizeChanged = z.infer<typeof ViewSizeChanged>

export const ViewNotification = z.discriminatedUnion('method', [
  z.object({
    method: z.literal(CITATION_AVAILABILITY),
    params: z.object({ registration: Registration, enabled: z.boolean() }),
  }),
  ViewModalChanged,
  ViewPageActions,
  z.object({ method: z.literal(VIEW_WINDOW_BAR), params: z.object({ enabled: z.boolean() }) }),
  z.object({ method: z.literal(VIEW_PARAMS_CHANGED), params: z.object({ params: ViewParams }) }),
  z.object({
    method: z.literal(VIEW_SELECTION),
    params: z.object({ refs: z.array(ComposeRef).max(COMPOSE_REFS_LIMIT) }),
  }),
  z.object({ method: z.literal(VIEW_CLOSE) }),
  ViewSizeChanged,
  ViewDragStarted,
  ViewDragEnded,
])

export type ViewNotification = z.infer<typeof ViewNotification>

export function parseViewNotification(data: unknown): ViewNotification | null {
  if (data && typeof data === 'object' && 'id' in data) return null
  const parsed = ViewNotification.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function viewRequestId(data: unknown): RequestId | null {
  if (!data || typeof data !== 'object') return null
  const parsed = RequestId.safeParse((data as { id?: unknown }).id)
  return parsed.success ? parsed.data : null
}

export const MessageDelivery = z.enum(['turn', 'steer'])

export type MessageDelivery = z.infer<typeof MessageDelivery>

export const ViewMessageResult = z.object({ threadId: z.string().min(1), delivery: MessageDelivery })

export type ViewMessageResult = z.infer<typeof ViewMessageResult>

export const ViewComposeResult = z.object({ composed: z.literal(true) })

export type ViewComposeResult = z.infer<typeof ViewComposeResult>

export const ViewUpdateModelContextResult = z.strictObject({})

export type ViewUpdateModelContextResult = z.infer<typeof ViewUpdateModelContextResult>

export const ViewOpenResult = z.object({ opened: z.literal(true) })

export type ViewOpenResult = z.infer<typeof ViewOpenResult>

export const ViewDelegateResult = z.object({
  threadId: z.string().min(1),
  parentId: z.string().min(1).nullable(),
  title: z.string(),
  link: z.string().min(1).max(PATH_LIMIT),
})

export type ViewDelegateResult = z.infer<typeof ViewDelegateResult>

export function viewParamsQuery(params: Readonly<Record<string, string>> | undefined) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) search.set(key, value)
  return search.toString()
}

export function viewParamsOfQuery(query: string): ViewParams | null {
  const params: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(query)) params[key] = value
  const parsed = ViewParams.safeParse(params)
  return parsed.success ? parsed.data : null
}

export const HostResponse = z.union([
  z.object({ id: RequestId, result: ReviewResult }),
  z.object({ id: RequestId, result: ViewBookmarkResult }),
  z.object({ id: RequestId, result: ViewMessageResult }),
  z.object({ id: RequestId, result: ViewComposeResult }),
  z.object({ id: RequestId, result: ViewOpenResult }),
  z.object({ id: RequestId, result: ViewDelegateResult }),
  z.object({ id: RequestId, result: ViewUpdateModelContextResult }),
  z.object({ id: RequestId, result: z.object({ projectId: ProjectId, name: z.string() }) }),
  z.object({ id: RequestId, result: ViewPickDirectoryResult }),
  z.object({ id: RequestId, error: z.object({ message: z.string() }) }),
])

export type HostResponse = z.infer<typeof HostResponse>

export function parseHostResponse(data: unknown): HostResponse | null {
  const parsed = HostResponse.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function messageText(content: readonly ViewContent[]) {
  return content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n\n')
    .trim()
}

export function messageImages(content: readonly ViewContent[]) {
  return content.flatMap((block) => (block.type === 'image' ? [{ data: block.data, mimeType: block.mimeType }] : []))
}
