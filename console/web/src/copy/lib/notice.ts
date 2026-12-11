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
    intro: '开始之前，请读一下这几条。',
    points: {
      models: '工作台不提供模型：对话用的是你自己的账号和 API key，费用由各家直接向你收，工作台不经手。',
      terms: '用哪一家，就遵守哪一家的使用条款。',
      personal: '工作台和配对的设备只给你自己用，不和别人共用账号和额度。',
      privacy: '工作台什么都不收集：没有遥测，没有崩溃上报。',
      remotion: REMOTION_ENGINE
        ? '这个版本带 Remotion：用 Remotion 出片的公司超过 3 人，要自己买 Remotion 的公司许可。'
        : null,
    },
    accept: '我知道了，开始用',
    accepting: '正在保存…',
    failed: '保存失败，请重试',
  },
  en: {
    title: 'Before you start',
    intro: 'Please read these points first.',
    points: {
      models:
        'DFS Console does not provide any AI model. Conversations run on your own accounts and API keys, and each provider bills you directly; the console never handles payment.',
      terms: 'Follow the terms of every provider you use.',
      personal:
        'The console and the devices you pair with it are for you alone. Do not share accounts or usage limits with anyone.',
      privacy: 'The console collects nothing: no telemetry, no crash reports.',
      remotion: REMOTION_ENGINE
        ? 'This build includes Remotion. A company of more than 3 people that renders videos with Remotion needs its own Remotion company license.'
        : null,
    },
    accept: 'Got it, start',
    accepting: 'Saving…',
    failed: "Couldn't save, please try again",
  },
}
