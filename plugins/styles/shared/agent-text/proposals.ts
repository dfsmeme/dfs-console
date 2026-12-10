import { bilingual } from '@dfs/contracts'

export const proposalsAgentText = bilingual({
  zh: {
    conflictMark: '以此为准',
    conflictNote: (chapter: unknown, CONFLICT_MARK: unknown) => `（与资料「${chapter}」不同，${CONFLICT_MARK}）`,
    where: (kind: unknown, section: unknown) => `${kind}，「${section}」`,
    rejectedLine: (id: unknown, where: unknown) => `- 不要 ${id}（${where}）`,
    versionNote: (adoptedVersion: unknown) => `，记为第 ${adoptedVersion} 版`,
    editedNote: (value: unknown) => `，改字后采纳：${value}`,
    adoptedLine: (id: unknown, where: unknown, version: unknown, edited: unknown) =>
      `- 采纳 ${id}（${where}${version}${edited}）`,
    handledIntro: (styleName: unknown) => `负责人在风格提议卡片上处理了「${styleName}」的提议：`,
  },
  en: {
    conflictMark: 'this takes precedence',
    conflictNote: (chapter: unknown, CONFLICT_MARK: unknown) =>
      ` (differs from "${chapter}" in the materials; ${CONFLICT_MARK})`,
    where: (kind: unknown, section: unknown) => `${kind}, "${section}"`,
    rejectedLine: (id: unknown, where: unknown) => `- Declined ${id} (${where})`,
    versionNote: (adoptedVersion: unknown) => `, recorded as version ${adoptedVersion}`,
    editedNote: (value: unknown) => `, adopted with edits: ${value}`,
    adoptedLine: (id: unknown, where: unknown, version: unknown, edited: unknown) =>
      `- Adopted ${id} (${where}${version}${edited})`,
    handledIntro: (styleName: unknown) =>
      `The user handled the proposals for "${styleName}" on the style proposal card:`,
  },
})
