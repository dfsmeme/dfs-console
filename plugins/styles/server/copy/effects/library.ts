import { bilingual } from '@dfs/contracts'

export const effectsLibraryCopy = bilingual({
  zh: {
    noEffect: '效果库里没有这条效果',
    notCurating: '这条效果不在整理中',
    deleted: '这条效果已删除',
    changedElsewhere: '这条效果已在别处修改',
    noDescription: '还没有描述：先用 update_effect_draft 写好描述再存',
    noCode:
      '没有 effect.js：照 skill『整理效果』写好效果的代码，或者做不出来时用 update_effect_draft 写明 unbuildable（为什么做不出来），只存描述',
    busy: '这条效果正在整理中：先在效果页接着整理或放弃，再调',
    badPath: (raw: string | number | null | undefined) => `路径不对：${raw}`,
    dotPath: (name: string | number | null | undefined) => `路径不能有点开头的部分：${name}`,
    badExtension: (value: string | number | null | undefined, name: string | number | null | undefined) =>
      `效果的文件只收这几种：${value}（${name}）`,
    caseClash: (path: string | number | null | undefined) => `和已有的 ${path} 只差大小写`,
    tooManyFiles: (EFFECT_FILES_LIMIT: string | number | null | undefined) => `效果的文件最多 ${EFFECT_FILES_LIMIT} 个`,
    tooLarge: (_000_000: string | number | null | undefined) => `效果的文件加起来最大 ${_000_000} MB`,
    noFile: (filePath: string | number | null | undefined) => `效果的文件里没有 ${filePath}`,
    nameLength: (EFFECT_NAME_LIMIT: string | number | null | undefined) => `名字要 1 到 ${EFFECT_NAME_LIMIT} 个字`,
    descriptionLength: (EFFECT_DESCRIPTION_LIMIT: string | number | null | undefined) =>
      `描述最多 ${EFFECT_DESCRIPTION_LIMIT} 字`,
    durationRange: (
      EFFECT_DURATION_MIN: string | number | null | undefined,
      EFFECT_DURATION_MAX: string | number | null | undefined,
    ) => `时长要在 ${EFFECT_DURATION_MIN} 到 ${EFFECT_DURATION_MAX} 秒之间`,
    unbuildableLength: (EFFECT_UNBUILDABLE_LIMIT: string | number | null | undefined) =>
      `做不出来的原因最多 ${EFFECT_UNBUILDABLE_LIMIT} 字`,
    emptyDescription: '描述不能是空的',
    noVersion: (to: string | number | null | undefined) => `没有第 ${to} 版`,
  },
  en: {
    noEffect: "This effect isn't in the effect library",
    notCurating: "This effect isn't being curated",
    deleted: 'This effect was deleted',
    changedElsewhere: 'This effect was changed elsewhere',
    noDescription: 'No description yet. Write one with update_effect_draft first, then save',
    noCode:
      'No effect.js. Write the effect code following the skill "Curate effect", or if it can\'t be built, write why with update_effect_draft (unbuildable) and save only the description',
    busy: 'This effect is being curated. Continue or discard it on the effect page first, then call again',
    badPath: (raw: string | number | null | undefined) => `Invalid path: ${raw}`,
    dotPath: (name: string | number | null | undefined) => `Path parts can't start with a dot: ${name}`,
    badExtension: (value: string | number | null | undefined, name: string | number | null | undefined) =>
      `Effect files can only be: ${value} (${name})`,
    caseClash: (path: string | number | null | undefined) => `Differs from the existing ${path} only in letter case`,
    tooManyFiles: (EFFECT_FILES_LIMIT: string | number | null | undefined) =>
      `Effects can have up to ${EFFECT_FILES_LIMIT} files`,
    tooLarge: (_000_000: string | number | null | undefined) => `Effect files can be up to ${_000_000} MB in total`,
    noFile: (filePath: string | number | null | undefined) => `The effect files don't include ${filePath}`,
    nameLength: (EFFECT_NAME_LIMIT: string | number | null | undefined) =>
      `The name must be 1 to ${EFFECT_NAME_LIMIT} characters`,
    descriptionLength: (EFFECT_DESCRIPTION_LIMIT: string | number | null | undefined) =>
      `The description can be up to ${EFFECT_DESCRIPTION_LIMIT} characters`,
    durationRange: (
      EFFECT_DURATION_MIN: string | number | null | undefined,
      EFFECT_DURATION_MAX: string | number | null | undefined,
    ) => `The length must be between ${EFFECT_DURATION_MIN} and ${EFFECT_DURATION_MAX} seconds`,
    unbuildableLength: (EFFECT_UNBUILDABLE_LIMIT: string | number | null | undefined) =>
      `The reason it can't be built can be up to ${EFFECT_UNBUILDABLE_LIMIT} characters`,
    emptyDescription: "The description can't be empty",
    noVersion: (to: string | number | null | undefined) => `No version ${to}`,
  },
})
