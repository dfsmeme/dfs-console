import { bilingual } from '@dfs/contracts'

export const projectAssetRemoveCopy = bilingual({
  zh: {
    onlyReferences: '只能移出 references/ 下的素材',
    notListed: (path: string) => `素材清单中没有 ${path}`,
    pulling: (path: string) => `正在拉取 ${path}，完成后可移出`,
    writeFailed: (message: string) => `素材清单写入失败\n${message}`,
    fileFailed: (path: string, message: string) => `已从素材清单移除，工程文件 ${path} 删除失败\n${message}`,
  },
  en: {
    onlyReferences: 'Only assets in references/ can be removed',
    notListed: (path: string) => `${path} isn't in the asset manifest`,
    pulling: (path: string) => `Pulling ${path}. Wait for the pull to finish before removing it`,
    writeFailed: (message: string) => `Couldn't write the asset manifest\n${message}`,
    fileFailed: (path: string, message: string) =>
      `Removed from the asset manifest, but couldn't delete ${path} in the project\n${message}`,
  },
})
