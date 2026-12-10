import { bilingual } from '@dfs/contracts'

export const armedCopy = bilingual({
  zh: {
    confirmLeft: (action: string | number | null | undefined, left: string | number | null | undefined) =>
      `确认${action} ${left}`,
    confirm: (action: string | number | null | undefined) => `确认${action}`,
  },
  en: {
    confirmLeft: (action: string | number | null | undefined, left: string | number | null | undefined) =>
      `Confirm ${action} ${left}`,
    confirm: (action: string | number | null | undefined) => `Confirm ${action}`,
  },
})
