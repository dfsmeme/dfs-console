import type { Language } from '@dfs/contracts'
import { REMOTION_ENGINE } from '../../../../shared/edition.ts'

export interface NoticeCopy {
  title: string
  intro: string
  points: {
    models: string
    terms: string
    personal: string
    privacy: string
    remotion: string | null
  }
  accept: string
  accepting: string
  failed: string
}

export const NOTICE_COPY: Record<Language, NoticeCopy> = {
  zh: {
    title: '使用须知',
    intro: '使用前，请阅读以下说明。',
    points: {
      models: '工作台不提供 AI 模型。请使用本人的账号或 API 密钥。费用由服务商直接收取，工作台不参与结算。',
      terms: '使用各项服务时，请遵守相应服务商的使用条款。',
      personal: '工作台及已配对的设备仅限本人使用，请勿与他人共用账号或使用额度。',
      privacy: '工作台不收集用户数据，不发送遥测数据或崩溃报告。',
      remotion: REMOTION_ENGINE
        ? '本版本包含 Remotion。超过 3 人的公司使用 Remotion 出片时，须自行购买 Remotion 的公司许可。'
        : null,
    },
    accept: '我已阅读，开始使用',
    accepting: '正在保存…',
    failed: '保存失败，请重试',
  },
  en: {
    title: 'Before you start',
    intro: 'Please review the following information.',
    points: {
      models:
        'DFS Console does not provide AI models. Use your own account or API key. Providers bill you directly. DFS Console does not handle payments.',
      terms: 'Follow each provider’s terms of service.',
      personal:
        'Only you may use DFS Console and its paired devices. Do not share your account or usage allowance with others.',
      privacy: 'DFS Console does not collect user data or send telemetry or crash reports.',
      remotion: REMOTION_ENGINE
        ? 'This version includes Remotion. Companies with more than 3 people must purchase their own Remotion company license to render videos with Remotion.'
        : null,
    },
    accept: 'Acknowledge and continue',
    accepting: 'Saving…',
    failed: "Couldn't save, please try again",
  },
}
