import { z } from 'zod'

export const VIDEO_PLATFORMS = ['fal', 'heygen'] as const

export const VideoPlatform = z.enum(VIDEO_PLATFORMS)

export type VideoPlatform = z.infer<typeof VideoPlatform>

export const HOST_VIDEO_PLATFORM_PATH = '/host/video-platform'

export const HostVideoPlatform = z.object({
  chosen: VideoPlatform.nullable(),
  platform: VideoPlatform.nullable(),
  key: z.string().min(1).nullable(),
  testUrl: z.string().nullable(),
})

export type HostVideoPlatform = z.infer<typeof HostVideoPlatform>

export function hostVideoPlatformPath(platform: VideoPlatform | null = null) {
  return platform ? `${HOST_VIDEO_PLATFORM_PATH}?platform=${platform}` : HOST_VIDEO_PLATFORM_PATH
}
