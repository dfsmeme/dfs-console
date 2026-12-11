import { bilingual } from '@dfs/contracts'

export const actionsCopy = bilingual({
  zh: {
    videoSound: '视频声音',
    video: '视频',
    audio: '音频',
    title: (
      context: string | number | null | undefined,
      path: string | number | null | undefined,
      fps: string | number | null | undefined,
      fps2: string | number | null | undefined,
    ) => `${context} · ${path} · ${fps}–${fps2} 秒`,
    phrases: ['提前 0.5 秒', '推后 0.5 秒', '音量调小一点', '音量调大一点', '删除这段', '换成……'],
    replacePhrase: '换成……',
    replaceWords: '换成',
  },
  en: {
    videoSound: 'Video sound',
    video: 'Video',
    audio: 'Audio',
    title: (
      context: string | number | null | undefined,
      path: string | number | null | undefined,
      fps: string | number | null | undefined,
      fps2: string | number | null | undefined,
    ) => `${context} · ${path} · ${fps}–${fps2}s`,
    phrases: ['0.5 s earlier', '0.5 s later', 'A bit quieter', 'A bit louder', 'Delete this clip', 'Replace with…'],
    replacePhrase: 'Replace with…',
    replaceWords: 'replace with ',
  },
})
