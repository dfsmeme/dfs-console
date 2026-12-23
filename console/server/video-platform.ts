import { bothOf, copyOf, type HostVideoPlatform, VIDEO_PLATFORMS, VideoPlatform } from '@dfs/contracts'
import type { SettingJson } from '../shared/api.ts'
import { videoPlatformCopy } from './copy/video-platform.ts'
import type { SecretStore } from './secrets.ts'
import type { SettingStorage, Settings } from './settings.ts'

export const VIDEO_SECTION = 'video'
export const VIDEO_PLATFORM_KEY = 'video.platform'
export const NO_VIDEO_PLATFORM = 'off'
export const SAVED_SECRET = 'saved'

const API_KEY = /^[\x21-\x7e]+$/

const PLATFORM_NAMES: Record<VideoPlatform, string> = { fal: 'fal', heygen: 'HeyGen' }

const KEY_PAGES: Record<VideoPlatform, string> = {
  fal: 'https://fal.ai/dashboard/keys',
  heygen: 'https://platform.heygen.com/api-keys',
}

export function videoKeySetting(platform: VideoPlatform) {
  return `video.${platform}Key`
}

export function videoKeySecret(platform: VideoPlatform) {
  return `video.${platform}.key`
}

function secretStorage(secrets: SecretStore, name: string): SettingStorage {
  return {
    write(value): SettingJson {
      if (value === '') {
        secrets.remove(name)
        return ''
      }
      secrets.set(name, String(value))
      return SAVED_SECRET
    },
    reset() {
      secrets.remove(name)
    },
  }
}

export function defineVideoPlatformSettings(settings: Settings, secrets: SecretStore) {
  settings.defineSection({
    id: VIDEO_SECTION,
    title: bothOf(videoPlatformCopy, 'section'),
    problem: null,
    icon: 'clapperboard',
  })
  settings.define(
    {
      key: VIDEO_PLATFORM_KEY,
      section: VIDEO_SECTION,
      label: bothOf(videoPlatformCopy, 'platform'),
      description: bothOf(videoPlatformCopy, 'platformDescription'),
      input: {
        type: 'enum',
        options: [
          { value: NO_VIDEO_PLATFORM, label: bothOf(videoPlatformCopy, 'off') },
          ...VIDEO_PLATFORMS.map((platform) => ({ value: platform, label: PLATFORM_NAMES[platform] })),
        ],
      },
      defaultValue: NO_VIDEO_PLATFORM,
      note: (value) => {
        const chosen = VideoPlatform.safeParse(value)
        if (!chosen.success || secrets.has(videoKeySecret(chosen.data))) return null
        const text = copyOf(videoPlatformCopy).needKey(PLATFORM_NAMES[chosen.data])
        return { tone: 'warning', text, link: KEY_PAGES[chosen.data] }
      },
    },
    ...VIDEO_PLATFORMS.map((platform) => ({
      key: videoKeySetting(platform),
      section: VIDEO_SECTION,
      label: bothOf(videoPlatformCopy, platform === 'fal' ? 'falKey' : 'heygenKey'),
      description: bothOf(videoPlatformCopy, platform === 'fal' ? 'falDescription' : 'heygenDescription'),
      input: { type: 'string' as const, maxLength: 512, optional: true },
      secret: true,
      defaultValue: '',
      check: (value: SettingJson) =>
        value === '' || API_KEY.test(String(value))
          ? { ok: true as const, value }
          : { ok: false as const, error: copyOf(videoPlatformCopy).badKey },
      storage: secretStorage(secrets, videoKeySecret(platform)),
    })),
  )
  for (const platform of VIDEO_PLATFORMS)
    settings.onChange(videoKeySetting(platform), () => settings.refresh(VIDEO_PLATFORM_KEY))
}

export function resolveVideoPlatform(
  settings: Settings,
  secrets: SecretStore,
  asked: VideoPlatform | null,
  testUrl: string | null = null,
): HostVideoPlatform {
  const chosen = VideoPlatform.safeParse(settings.get(VIDEO_PLATFORM_KEY)).data ?? null
  const platform = asked ?? chosen
  return { chosen, platform, key: platform ? secrets.get(videoKeySecret(platform)) : null, testUrl }
}
