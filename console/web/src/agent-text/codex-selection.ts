import { bilingual } from '@dfs/contracts'

type Value = string | number

export const codexSelectionText = bilingual({
  zh: {
    intro: 'DFS 视频项目里用户选中的内容。用 DFS 的工具按 ID 读取或修改，版本号变了先重新读取',
    project: (id: Value, name: Value) => `project: ${id}（${name}）`,
    panel: (id: Value, version: Value, name: Value) => `panel: ${id}，版本 ${version}，名字「${name}」`,
    layer: (id: Value, revision: Value, start: Value, end: Value, name: Value) =>
      `layer: ${id}，时间线版本 ${revision}，${start}–${end} 秒，名字「${name}」`,
    moment: (at: Value, revision: Value) => `at: ${at} 秒，时间线版本 ${revision}`,
    asset: (id: Value, name: Value) => `asset: ${id}，名字「${name}」`,
    segment: (start: Value, end: Value) => `，选中 ${start}–${end} 秒`,
    render: (id: Value, name: Value) => `render: ${id}，名字「${name}」`,
  },
  en: {
    intro:
      'What the user selected in a DFS video project. Read or change it by ID with the DFS tools, and read it again first if a version has changed',
    project: (id: Value, name: Value) => `project: ${id} (${name})`,
    panel: (id: Value, version: Value, name: Value) => `panel: ${id}, version ${version}, name "${name}"`,
    layer: (id: Value, revision: Value, start: Value, end: Value, name: Value) =>
      `layer: ${id}, timeline revision ${revision}, ${start}–${end} s, name "${name}"`,
    moment: (at: Value, revision: Value) => `at: ${at} s, timeline revision ${revision}`,
    asset: (id: Value, name: Value) => `asset: ${id}, name "${name}"`,
    segment: (start: Value, end: Value) => `, selected ${start}–${end} s`,
    render: (id: Value, name: Value) => `render: ${id}, name "${name}"`,
  },
})
