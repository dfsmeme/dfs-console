import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { MonitorPlay } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { HeaderAction } from '@/editor/header-actions'
import { appUrl } from '@/lib/app-url'
import { embedded, openViewInHost } from '@/lib/host'
import { buttonText, durationText } from '../../../shared/render-text'
import {
  RENDER_ROUND_PARAM,
  RENDERS_PATH,
  type RenderComposition,
  type RendersState,
  type RenderTarget,
} from '../../../shared/renders'
import { renderButtonCopy } from '../copy/renders/render-button'
import { useRendersState } from './api'
import { rendersOpenRequest } from './renders'
import { StartRenderDialog } from './start-dialog'

export function openRenders(params: Record<string, string> = {}) {
  if (!embedded) {
    const query = new URLSearchParams(params).toString()
    window.open(appUrl(`${RENDERS_PATH}${query ? `?${query}` : ''}`), '_blank', 'noopener')
    return Promise.resolve()
  }
  return openViewInHost(rendersOpenRequest(params))
}

function useFinishToast(state: RendersState | null) {
  const copy = useCopy(renderButtonCopy)

  const watching = useRef<string | null>(null)
  useEffect(() => {
    if (!state) return
    if (state.active) {
      watching.current = state.active.id
      return
    }
    const id = watching.current
    if (!id) return
    const record = state.records.find((entry) => entry.id === id)
    if (!record) return
    watching.current = null
    const round = String(record.round)
    const open = () => void openRenders({ [RENDER_ROUND_PARAM]: round }).catch(() => {})
    if (record.result === 'done') {
      toastManager.add({
        title: copy.done,
        description: copy.doneBody(record.round, record.name, durationText(record.finishedAt - record.startedAt)),
        type: 'success',
        actionProps: { children: copy.view, onClick: open },
      })
    } else if (record.result === 'failed') {
      toastManager.add({
        title: copy.failed(record.name),
        description: record.failure?.reason ?? copy.unknown,
        type: 'error',
        actionProps: { children: copy.details, onClick: open },
      })
    }
  }, [state, copy.unknown, copy.done, copy.view, copy.failed, copy.doneBody, copy.details])
}

export function useRenderAction(
  target: RenderTarget | null,
  compositions: readonly RenderComposition[],
): {
  action: HeaderAction | null
  dialog: ReactNode
} {
  const copy = useCopy(renderButtonCopy)

  const state = useRendersState()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useFinishToast(state)
  const given = useMemo(() => (target ? { target, list: [...compositions] } : null), [target, compositions])
  if (!state || !target || compositions.length === 0) return { action: null, dialog: null }
  const job = state.active
  if (job) {
    return {
      action: {
        kind: 'button',
        id: 'render',
        place: 'main',
        rank: 0,
        icon: <Spinner className="size-3.5" />,
        label: buttonText(job),
        hint: error ?? buttonText(job),
        ariaLabel: buttonText(job),
        testId: 'render-button',
        active: true,
        onClick: () => {
          setError(null)
          openRenders().catch((caught: Error) => setError(caught.message))
        },
      },
      dialog: null,
    }
  }
  return {
    action: {
      kind: 'button',
      id: 'render',
      place: 'main',
      rank: 0,
      icon: <MonitorPlay />,
      label: copy.render,
      hint: copy.render,
      ariaLabel: copy.render,
      testId: 'render-button',
      onClick: () => setOpen(true),
    },
    dialog: <StartRenderDialog open={open} onOpenChange={setOpen} state={state} target={target} compositions={given} />,
  }
}
