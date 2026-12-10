import { bilingual } from '@dfs/contracts'

export const agentInstructionsCopy = bilingual({
  zh: {
    readFailed: (file: string) => `${file} 读取失败`,
    empty: (file: string) => `${file} 内容为空`,
    tooLong: (file: string, limit: number) => `${file} 超过 ${limit} 字`,
    noFront: '缺少开头的 name 和 description',
    badName: 'name 只能用小写字母、数字和连字符，最长 64 个字符',
    nameMismatch: (folder: string) => `name 与目录名 ${folder} 不一致`,
    noDescription: '缺少 description',
    descriptionTooLong: (limit: number) => `description 超过 ${limit} 字`,
    skillTooLong: (limit: number) => `超过 ${limit} 字`,
    skillsDirFailed: (dir: string) => `skill 目录 ${dir} 读取失败`,
    duplicate: (name: string) => `与其他插件的 skill 重名：${name}`,
  },
  en: {
    readFailed: (file: string) => `Could not read ${file}`,
    empty: (file: string) => `${file} is empty`,
    tooLong: (file: string, limit: number) => `${file} is longer than ${limit} characters`,
    noFront: 'Missing name and description at the top',
    badName: 'name can only use lowercase letters, digits and hyphens, up to 64 characters',
    nameMismatch: (folder: string) => `name does not match the folder name ${folder}`,
    noDescription: 'Missing description',
    descriptionTooLong: (limit: number) => `description is longer than ${limit} characters`,
    skillTooLong: (limit: number) => `Longer than ${limit} characters`,
    skillsDirFailed: (dir: string) => `Could not read skill folder ${dir}`,
    duplicate: (name: string) => `Same skill name as another plugin: ${name}`,
  },
})
