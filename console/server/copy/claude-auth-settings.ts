import { bilingual } from '@dfs/contracts'

export const claudeAuthSettingsCopy = bilingual({
  zh: {
    releaseNote:
      '此构建只支持 API key 或云厂商（Amazon Bedrock、Google Vertex AI、Microsoft Foundry），不使用本机 Claude 订阅。',
    unknownAuth: '未知登录配置',
    tooLong: '值不能超过 8KB',
    duplicate: (name: string | number | null | undefined) => `重复：${name}`,
    needValue: (label: string | number | null | undefined) => `${label} 需填写值`,
    authMode: '登录方式',
    authCredentials: '登录配置',
  },
  en: {
    releaseNote:
      'This build supports API keys and cloud providers (Amazon Bedrock, Google Vertex AI, Microsoft Foundry). It does not use your local Claude subscription.',
    unknownAuth: 'Unknown sign-in config',
    tooLong: "Value can't exceed 8 KB",
    duplicate: (name: string | number | null | undefined) => `Duplicate: ${name}`,
    needValue: (label: string | number | null | undefined) => `${label} needs a value`,
    authMode: 'Sign-in method',
    authCredentials: 'Sign-in config',
  },
})
