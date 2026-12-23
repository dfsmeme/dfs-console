import { bilingual } from '@dfs/contracts'

export const videoPlatformCopy = bilingual({
  zh: {
    section: '视频平台',
    platform: '使用的平台',
    platformDescription:
      '分镜表用它生成缺的画面。每次提交前都要在分镜表上确认，费用由平台按你的账号计。换平台后，还没确认的请求要重新提',
    off: '不使用',
    falKey: 'fal 的 API key',
    falDescription: '能请求取消。条款写明上传内容只用来提供服务，匿名的用量数据可用来改进产品和模型',
    heygenKey: 'HeyGen 的 API key',
    heygenDescription: '提交后不能取消。条款允许把上传内容用于训练模型，且不能撤回',
    needKey: (name: string) => `还没填 ${name} 的 API key，现在不会提交任何东西。获取 key`,
    badKey: 'API key 里不能有空格、换行或中文',
  },
  en: {
    section: 'Video platform',
    platform: 'Platform',
    platformDescription:
      'The storyboard uses it to generate missing visuals. You confirm every submission on the storyboard, and the platform bills your account. After switching platforms, unconfirmed requests must be made again',
    off: 'None',
    falKey: 'fal API key',
    falDescription:
      'Supports cancellation requests. Its terms say uploads are only used to provide the service; anonymized usage data may improve its products and models',
    heygenKey: 'HeyGen API key',
    heygenDescription:
      "Jobs can't be canceled once submitted. Its terms allow training models on uploaded content, and this can't be revoked",
    needKey: (name: string) => `No ${name} API key yet, so nothing will be submitted. Get a key`,
    badKey: "The API key can't contain spaces, line breaks or non-ASCII characters",
  },
})
