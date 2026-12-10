import { bilingual } from '@dfs/contracts'

export const claudeAuthCopy = bilingual({
  zh: {
    region: '区域',
    awsProfile: 'AWS 配置名',
    awsDefault: '空着用默认的 AWS 凭据',
    awsCredentials: '空着用 AWS 凭据',
    projectId: '项目 ID',
    resource: '资源名',
    entra: '空着用 Microsoft Entra ID',
  },
  en: {
    region: 'Region',
    awsProfile: 'AWS profile',
    awsDefault: 'Leave empty to use the default AWS credentials',
    awsCredentials: 'Leave empty to use AWS credentials',
    projectId: 'Project ID',
    resource: 'Resource name',
    entra: 'Leave empty to use Microsoft Entra ID',
  },
})
