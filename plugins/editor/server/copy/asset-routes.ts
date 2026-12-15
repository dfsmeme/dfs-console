import { bilingual } from '@dfs/contracts'

export const assetRoutesCopy = bilingual({
  zh: {
    cantOpen: '项目无法打开',
    needId: (BAD_PATH: string | number | null | undefined) => `要给素材 ID（ast_…）；${BAD_PATH}`,
  },
  en: {
    cantOpen: "Can't open the project",
    needId: (BAD_PATH: string | number | null | undefined) => `An asset ID (ast_…) is required; ${BAD_PATH}`,
  },
})
