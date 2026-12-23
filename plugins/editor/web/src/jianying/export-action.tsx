import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { FolderOutput } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { HeaderAction } from '@/editor/header-actions'
import { jianyingPercent } from '../../../shared/jianying'
import { exportCopy } from '../copy/jianying/export'
import { JianyingDialog } from './export-dialog'
import { useJianying } from './use-export'

export function useJianyingAction(
  enabled: boolean,
  ready: boolean,
): { action: HeaderAction | null; dialog: ReactNode } {
  const copy = useCopy(exportCopy)
  const [open, setOpen] = useState(false)
  const { state, start, cancel, refresh } = useJianying(enabled, (result) => {
    if (open || result.state === 'canceled') return
    toastManager.add({
      title: result.state === 'done' ? copy.done : copy.failed,
      description: result.state === 'done' ? result.name : (result.error ?? undefined),
      type: result.state === 'done' ? 'success' : 'error',
      actionProps: { children: copy.view, onClick: () => setOpen(true) },
    })
  })
  if (!enabled || !state) return { action: null, dialog: null }
  const label = state.active ? copy.running(jianyingPercent(state.active)) : copy.action
  return {
    action: {
      kind: 'button',
      id: 'jianying',
      rank: 1,
      icon: state.active ? <Spinner className="size-3.5" /> : <FolderOutput />,
      label,
      menuLabel: label,
      hint: ready ? label : copy.needLayers,
      ariaLabel: label,
      testId: 'jianying-button',
      active: Boolean(state.active),
      onClick: () => {
        void refresh()
        setOpen(true)
      },
    },
    dialog: (
      <JianyingDialog
        open={open}
        onOpenChange={setOpen}
        state={state}
        ready={ready}
        onStart={start}
        onCancel={cancel}
      />
    ),
  }
}
