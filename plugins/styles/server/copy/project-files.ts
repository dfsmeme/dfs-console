import { bilingual } from '@dfs/contracts'

export const projectFilesCopy = bilingual({
  zh: {
    needTarget: '要写拷到项目里的哪个路径',
    slashes: '路径用 / 分隔',
    relative: '写相对项目目录的路径',
    noDots: '路径不能含 .. 或 .',
    noHidden: '不能拷进 .dfs/ 和 .git/',
    itemProblem: (to: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${to}：${problem}`,
    outside: (to: string | number | null | undefined) => `${to}：不在项目目录里`,
    parentBad: (to: string | number | null | undefined) => `${to}：上级目录不在项目里或不是目录`,
    exists: (to: string | number | null | undefined) => `${to}：已经有同名的目录或链接`,
    parentOutside: (to: string | number | null | undefined) => `${to}：上级目录不在项目里`,
    projectsFailed: (status: string | number | null | undefined) => `取不到项目列表：返回 ${status}`,
    noProject: '项目列表里没有这个项目',
    noProjectDir: '工作台没给这个项目的目录',
    needRelative: '要写项目目录里的相对路径，不能有 ..',
    notInProject: (relative: string | number | null | undefined) => `项目里没有 ${relative}`,
    projectOnly: '只能用项目目录里的文件',
    notFile: (relative: string | number | null | undefined) => `${relative} 不是文件`,
  },
  en: {
    needTarget: 'Write which path in the project to copy to',
    slashes: 'Separate the path with /',
    relative: 'Write a path relative to the project folder',
    noDots: "The path can't contain .. or .",
    noHidden: "Can't copy into .dfs/ or .git/",
    itemProblem: (to: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${to}: ${problem}`,
    outside: (to: string | number | null | undefined) => `${to}: not in the project folder`,
    parentBad: (to: string | number | null | undefined) =>
      `${to}: the parent folder isn't in the project or isn't a folder`,
    exists: (to: string | number | null | undefined) => `${to}: a folder or link with the same name already exists`,
    parentOutside: (to: string | number | null | undefined) => `${to}: the parent folder isn't in the project`,
    projectsFailed: (status: string | number | null | undefined) => `Couldn't get the project list: status ${status}`,
    noProject: "This project isn't in the project list",
    noProjectDir: "The console didn't give this project's folder",
    needRelative: 'Write a relative path inside the project folder, without ..',
    notInProject: (relative: string | number | null | undefined) => `${relative} isn't in the project`,
    projectOnly: 'Only files inside the project folder can be used',
    notFile: (relative: string | number | null | undefined) => `${relative} isn't a file`,
  },
})
