import { bilingual } from '@dfs/contracts'

export const projectAssetRemoveCopy = bilingual({
  zh: {
    onlyReferences: '只能移出放在 references/ 里的素材',
    notListed: (path: string) => `素材清单里没有 ${path}`,
    pulling: (path: string) => `${path} 还在拉取，拉完再移出`,
    writeFailed: (message: string) => `没能写入素材清单\n${message}`,
    fileFailed: (path: string, message: string) => `已从素材清单去掉，工程里的 ${path} 没能删掉\n${message}`,
  },
  en: {
    onlyReferences: 'Only assets in references/ can be removed',
    notListed: (path: string) => `${path} isn't in the asset manifest`,
    pulling: (path: string) => `${path} is still being pulled. Remove it once that's done`,
    writeFailed: (message: string) => `Couldn't write the asset manifest\n${message}`,
    fileFailed: (path: string, message: string) =>
      `Removed from the asset manifest, but couldn't delete ${path} in the project\n${message}`,
  },
})
