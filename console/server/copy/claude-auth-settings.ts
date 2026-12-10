import { bilingual } from '@dfs/contracts'

export const claudeAuthSettingsCopy = bilingual({
  zh: {
    releaseNote:
      '发布版的 Claude 只用你自己的 API key 或云厂商（Amazon Bedrock、Google Vertex AI、Microsoft Foundry），不用本机 claude 登录的订阅',
    unknownAuth: '不认识的登录配置',
    tooLong: '值不能超过 8KB',
    duplicate: (name: string | number | null | undefined) => `重复：${name}`,
    needValue: (label: string | number | null | undefined) => `${label} 需填写值`,
    authMode: '登录方式',
    authCredentials: '登录配置',
  },
  en: {
    releaseNote:
      'The release build of Claude only uses your own API key or a cloud provider (Amazon Bedrock, Google Vertex AI, Microsoft Foundry), not the subscription claude is signed in with on this machine',
    unknownAuth: 'Unknown sign-in config',
    tooLong: "Value can't exceed 8 KB",
    duplicate: (name: string | number | null | undefined) => `Duplicate: ${name}`,
    needValue: (label: string | number | null | undefined) => `${label} needs a value`,
    authMode: 'Sign-in method',
    authCredentials: 'Sign-in config',
  },
})
