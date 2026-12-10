import type { ModalDismissReason } from '@dfs/contracts'

export type ModalDismisser = (reason: ModalDismissReason) => void

export function createModalStack(report: (open: boolean) => void) {
  const stack: ModalDismisser[] = []
  return {
    open(dismiss: ModalDismisser) {
      stack.push(dismiss)
      if (stack.length === 1) report(true)
      return () => {
        const index = stack.lastIndexOf(dismiss)
        if (index < 0) return
        stack.splice(index, 1)
        if (!stack.length) report(false)
      }
    },
    dismiss(reason: ModalDismissReason) {
      stack.at(-1)?.(reason)
    },
  }
}
