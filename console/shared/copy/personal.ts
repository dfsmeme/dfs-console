import { CLAUDE_SUBSCRIPTION, REMOTION_ENGINE } from '../edition.ts'

export const personalCopy = {
  zh: {
    terminal: CLAUDE_SUBSCRIPTION ? '终端里的登录' : '',
    stepRemotion: REMOTION_ENGINE
      ? (remotion: string | number | null | undefined) => `用 create-video 创建 ${remotion} 工程并安装依赖`
      : (_remotion: string | number | null | undefined) => '',
  },
  en: {
    terminal: CLAUDE_SUBSCRIPTION ? 'Terminal sign-in' : '',
    stepRemotion: REMOTION_ENGINE
      ? (remotion: string | number | null | undefined) =>
          `Create the ${remotion} project with create-video and install dependencies`
      : (_remotion: string | number | null | undefined) => '',
  },
}
