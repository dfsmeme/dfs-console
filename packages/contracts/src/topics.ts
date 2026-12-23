import { z } from 'zod'
import { AssetId, ProjectId } from './ids.ts'

export const TOPICS_PLUGIN_ID = 'topics'
export const topicBriefPath = (projectId: string) => `api/brief?project=${encodeURIComponent(projectId)}`

const detail = z.string().trim().min(1).max(3000)
export const TopicOutline = z.object({
  id: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(200),
  hook: detail,
  sections: z
    .array(z.object({ point: detail, evidence: detail }))
    .min(2)
    .max(12),
  ending: detail,
})
export type TopicOutline = z.infer<typeof TopicOutline>

export const TopicMaterial = z.object({
  kind: z.enum(['text', 'link', 'note', 'image', 'video', 'recording']),
  text: z.string().trim().min(1).max(12000),
  url: z.httpUrl().max(4096).optional(),
  assetId: AssetId.optional(),
})
export type TopicMaterial = z.infer<typeof TopicMaterial>

export const TopicBrief = z.object({
  projectId: ProjectId,
  title: z.string().trim().min(1).max(200),
  brief: z.string().max(20000),
  outline: TopicOutline,
  materials: z.array(TopicMaterial),
})
export type TopicBrief = z.infer<typeof TopicBrief>

export const TopicBriefResponse = z.object({ brief: TopicBrief.nullable() })
export type TopicBriefResponse = z.infer<typeof TopicBriefResponse>
