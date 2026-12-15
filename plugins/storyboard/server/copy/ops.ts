import { bilingual } from '@dfs/contracts'

export const opsCopy = bilingual({
  zh: {
    owner: '负责人',
    agent: '助手',
    needField: (op: string | number | null | undefined, field: string | number | null | undefined) =>
      `${op} 要给 ${field}`,
    badFormat: (what: string | number | null | undefined) => `${what} 的格式不对`,
    whatIssues: (what: string | number | null | undefined, value: string | number | null | undefined) =>
      `${what}：${value}`,
    segment: '起止',
    noPanel: (id: string | number | null | undefined) => `分镜表中不存在分镜 ${id}`,
    changedBy: (what: string | number | null | undefined, by: string | number | null | undefined) =>
      `保存失败：${what}已被${by}修改`,
    aLine: '一句口播',
    textChanged: (id: string | number | null | undefined, value: string | number | null | undefined) =>
      `分镜 ${id} 的「${value}」已改字，原录音段已移除`,
    aMaterial: '一个素材',
    aPanel: '一个分镜',
    idTaken: (id: string | number | null | undefined) => `ID ${id} 已存在`,
    idUsed: (id: string | number | null | undefined) => `ID ${id} 用过，换一个或不写`,
    lineIdUsed: (id: string | number | null | undefined) =>
      `句 ID ${id} 用过，只收原句。要保住这个 ID：先带 ID 原样写回原句，写成后再改字；新的一句不写 ID`,
    materialIdUsed: (id: string | number | null | undefined) =>
      `素材 ID ${id} 用过，只收原素材。要保住这个 ID：先带 ID 原样写回原素材，写成后再改；新的素材不写 ID`,
    panelLabel: (id: string | number | null | undefined) => `分镜 ${id}`,
    panelWord: '分镜',
    afterMissing: (what: string | number | null | undefined, after: string | number | null | undefined) =>
      `要接在后面的${what} ${after} 不在`,
    badRef: (field: string | number | null | undefined) => `${field} 要写成 asset:<素材 ID> 或 project:<项目里的路径>`,
    board: '整份',
    boardLabel: '整份',
    needPanels: 'add_panels 要给 panels',
    panelPrefix: (id: string | number | null | undefined) => `分镜 ${id} `,
    material: '素材',
    needWhat: '还没有的素材要写拍什么、录什么',
    materialLabel: (id: string | number | null | undefined) => `素材 ${id}`,
    noMaterial: (id: string | number | null | undefined) => `分镜表中不存在素材 ${id}`,
    needList: (what: string | number | null | undefined) => `${what} 要是一组字`,
    hasEmpty: (what: string | number | null | undefined) => `${what} 里有空的`,
    needReplace: 'replace_panels 要给 panels',
    afterPanel: (after: string | number | null | undefined) => `要接在后面的分镜 ${after} 不在`,
    idRepeated: (id: string | number | null | undefined) => `ID ${id} 重复`,
    panelLines: (id: string | number | null | undefined) => `分镜 ${id} 的口播`,
    materialNotHere: (id: string | number | null | undefined) => `素材 ${id} 不在这几个分镜里`,
    newNeedWhat: '新加的素材要写拍什么、录什么',
    noOp: (op: string | number | null | undefined) => `没有操作 ${op}`,
    storyboard: '分镜',
  },
  en: {
    owner: 'the owner',
    agent: 'the agent',
    needField: (op: string | number | null | undefined, field: string | number | null | undefined) =>
      `${op} needs ${field}`,
    badFormat: (what: string | number | null | undefined) => `${what} has the wrong format`,
    whatIssues: (what: string | number | null | undefined, value: string | number | null | undefined) =>
      `${what}: ${value}`,
    segment: 'Start and end',
    noPanel: (id: string | number | null | undefined) => `Panel ${id} isn't in the storyboard`,
    changedBy: (what: string | number | null | undefined, by: string | number | null | undefined) =>
      `Couldn't save: ${what}was changed by ${by}`,
    aLine: 'A voiceover line',
    textChanged: (id: string | number | null | undefined, value: string | number | null | undefined) =>
      `The text of "${value}" in panel ${id} changed, so its old take was removed`,
    aMaterial: 'A material',
    aPanel: 'A panel',
    idTaken: (id: string | number | null | undefined) => `ID ${id} already exists`,
    idUsed: (id: string | number | null | undefined) => `ID ${id} was used before; pick another or leave it out`,
    lineIdUsed: (id: string | number | null | undefined) =>
      `Sentence ID ${id} was used before and only takes its original sentence. To keep this ID, first write the original sentence back unchanged with the ID, then edit the text in a second write; for a new sentence, leave the ID out`,
    materialIdUsed: (id: string | number | null | undefined) =>
      `Material ID ${id} was used before and only takes its original material. To keep this ID, first write the original material back unchanged with the ID, then edit it in a second write; for a new material, leave the ID out`,
    panelLabel: (id: string | number | null | undefined) => `Panel ${id}`,
    panelWord: 'panel',
    afterMissing: (what: string | number | null | undefined, after: string | number | null | undefined) =>
      `The ${what} ${after} to insert after doesn't exist`,
    badRef: (field: string | number | null | undefined) =>
      `${field} must be asset:<asset ID> or project:<path in the project>`,
    board: 'The whole storyboard ',
    boardLabel: 'The whole storyboard',
    needPanels: 'add_panels needs panels',
    panelPrefix: (id: string | number | null | undefined) => `Panel ${id} `,
    material: 'Material',
    needWhat: "A material that doesn't exist yet needs a note on what to shoot or record",
    materialLabel: (id: string | number | null | undefined) => `Material ${id}`,
    noMaterial: (id: string | number | null | undefined) => `Material ${id} isn't in the storyboard`,
    needList: (what: string | number | null | undefined) => `${what} must be a list of strings`,
    hasEmpty: (what: string | number | null | undefined) => `${what} has an empty item`,
    needReplace: 'replace_panels needs panels',
    afterPanel: (after: string | number | null | undefined) => `The panel ${after} to insert after doesn't exist`,
    idRepeated: (id: string | number | null | undefined) => `ID ${id} is repeated`,
    panelLines: (id: string | number | null | undefined) => `Voiceover of panel ${id}`,
    materialNotHere: (id: string | number | null | undefined) => `Material ${id} isn't in these panels`,
    newNeedWhat: 'A new material needs a note on what to shoot or record',
    noOp: (op: string | number | null | undefined) => `No operation ${op}`,
    storyboard: 'Storyboard',
  },
})
