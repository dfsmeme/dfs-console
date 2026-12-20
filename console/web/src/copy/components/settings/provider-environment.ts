import { bilingual } from '@dfs/contracts'

export const providerEnvironmentCopy = bilingual({
  zh: {
    badName: '变量名只能包含字母、数字和下划线，且不能以数字开头',
    variables: '环境变量',
    addVariable: '添加变量',
    nameOf: (value: string | number | null | undefined) => `第 ${value} 个变量的名称`,
    removeVariable: (value: string | number | null | undefined) => `删除变量 ${value}`,
    saved: '已保存',
    value: '值',
    valueOf: (value: string | number | null | undefined) => `第 ${value} 个变量的值`,
    markSensitive: (value: string | number | null | undefined) => `把变量 ${value} 标为敏感`,
    enterNewValue: '填写新值后才能修改',
    sensitive: '敏感',
    plain: '明文',
  },
  en: {
    badName: "Names can only contain letters, digits and underscores, and can't start with a digit",
    variables: 'Environment variables',
    addVariable: 'Add variable',
    nameOf: (value: string | number | null | undefined) => `Name of variable ${value}`,
    removeVariable: (value: string | number | null | undefined) => `Remove variable ${value}`,
    saved: 'Saved',
    value: 'Value',
    valueOf: (value: string | number | null | undefined) => `Value of variable ${value}`,
    markSensitive: (value: string | number | null | undefined) => `Mark variable ${value} as sensitive`,
    enterNewValue: 'Enter a new value to change it',
    sensitive: 'Sensitive',
    plain: 'Plain text',
  },
})
