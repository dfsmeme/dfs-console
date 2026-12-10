import { bilingual } from '@dfs/contracts'

export const usesCopy = bilingual({
  zh: {
    timeout: '响应超时',
    status: (status: string | number | null | undefined) => `返回 ${status}`,
    badResponse: '分镜返回的格式无效',
  },
  en: {
    timeout: 'Response timed out',
    status: (status: string | number | null | undefined) => `Status ${status}`,
    badResponse: 'The storyboard returned an invalid format',
  },
})
