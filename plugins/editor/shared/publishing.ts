import type { RenderBy } from '@dfs/contracts'
import { z } from 'zod'
import type { RenderMedia } from './renders.ts'

export const COVER_RATIOS = ['3:4', '4:3', '16:9'] as const
export type CoverRatio = (typeof COVER_RATIOS)[number]
export const MASTER_RATIO: CoverRatio = '3:4'

export const COVER_SIZES: Record<CoverRatio, { width: number; height: number }> = {
  '3:4': { width: 1080, height: 1440 },
  '4:3': { width: 1440, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
}

export const COVER_MAX_BYTES = 32 * 1024 * 1024
export const IDEAS_MIN = 10
export const IDEAS_MAX = 30
export const ACTIVITIES_MAX = 40
export const ACTIVITY_FRESH_DAYS = 7
export const PUBLISH_SECTION_PARAM = 'section'
export const PUBLISH_SECTIONS = ['covers', 'publishing'] as const
export type PublishSection = (typeof PUBLISH_SECTIONS)[number]

export type CoverSource = 'codex' | 'file' | 'upload'

export interface Cover {
  id: string
  ratio: CoverRatio
  from: string | null
  source: CoverSource
  note: string
  by: RenderBy
  createdAt: number
}

export const IdeaText = z.object({
  title: z.string().trim().min(1).max(100),
  copy: z.string().trim().min(1).max(2000),
  tags: z
    .array(
      z
        .string()
        .trim()
        .transform((tag) => tag.replace(/^[#\uff03]+/, ''))
        .pipe(z.string().regex(/^[^\s#\uff03]{1,50}$/)),
    )
    .min(1)
    .max(15)
    .transform((tags) => [...new Set(tags)]),
})
export type IdeaText = z.infer<typeof IdeaText>

export interface PublishIdea extends IdeaText {
  id: string
  edited: boolean
}

const Day = z.iso.date()
export const ActivityText = z.object({
  platform: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  detail: z.string().trim().min(1).max(600),
  tags: IdeaText.shape.tags.or(z.array(z.never()).max(0)),
  url: z.httpUrl().max(2048),
  evidence: z.string().trim().min(1).max(400),
  starts: Day.nullable(),
  ends: Day.nullable(),
  checkedAt: Day,
})
export type ActivityText = z.infer<typeof ActivityText>

export interface PublishActivity extends ActivityText {
  id: string
}

export interface Publishing {
  covers: Cover[]
  selected: Partial<Record<CoverRatio, { id: string; by: RenderBy }>>
  ideas: PublishIdea[]
  picked: string | null
  activities: PublishActivity[]
}

export const EMPTY_PUBLISHING: Publishing = { covers: [], selected: {}, ideas: [], picked: null, activities: [] }

export interface PublishingView extends Publishing {
  renderId: string
  ratios: CoverRatio[]
}

export const PublishingChange = z.discriminatedUnion('type', [
  z.object({ type: z.literal('select-cover'), id: z.string() }),
  z.object({ type: z.literal('delete-cover'), id: z.string() }),
  z.object({ type: z.literal('edit-idea'), id: z.string(), text: IdeaText }),
  z.object({ type: z.literal('pick-idea'), id: z.string().nullable() }),
  z.object({ type: z.literal('delete-idea'), id: z.string() }),
  z.object({ type: z.literal('delete-activity'), id: z.string() }),
])
export type PublishingChange = z.infer<typeof PublishingChange>

export type PublishingResponse = { ok: true; publishing: PublishingView } | { ok: false; error: string }

export function coverRatiosOf(media: Pick<RenderMedia, 'width' | 'height'> | null): CoverRatio[] {
  const landscape = Boolean(media?.width && media.height && media.width > media.height)
  return landscape ? [...COVER_RATIOS] : ['3:4', '4:3']
}

export function dayOf(time: number) {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export type ActivityState = 'open' | 'upcoming' | 'ended' | 'undated'

export function activityState(activity: Pick<ActivityText, 'starts' | 'ends'>, today: string): ActivityState {
  if (activity.ends && activity.ends < today) return 'ended'
  if (activity.starts && activity.starts > today) return 'upcoming'
  return activity.ends ? 'open' : 'undated'
}

export function daysSinceCheck(activity: Pick<ActivityText, 'checkedAt'>, today: string) {
  return Math.round((Date.parse(today) - Date.parse(activity.checkedAt)) / 86_400_000)
}

export function tagsText(tags: readonly string[]) {
  return tags.map((tag) => `#${tag}`).join(' ')
}

export function captionText(idea: Pick<IdeaText, 'copy' | 'tags'>) {
  return `${idea.copy}\n\n${tagsText(idea.tags)}`
}

export function isPublishSection(value: string | null): value is PublishSection {
  return PUBLISH_SECTIONS.includes(value as PublishSection)
}
