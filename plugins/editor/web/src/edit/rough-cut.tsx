import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Label } from '@dfs/ui/components/ui/label'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { Clapperboard } from 'lucide-react'
import { useState } from 'react'
import { layersCopy } from '../copy/edit/layers'
import type { Edit } from './use-edit'

export function RoughCut({ edit, onNotes }: { edit: Edit; onNotes: (notes: readonly string[]) => void }) {
  const copy = useCopy(layersCopy)
  const [captions, setCaptions] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try {
      const notes = await edit.store.rough(captions)
      onNotes(notes)
      toastManager.add({ title: notes.length ? copy.roughLeft(notes.length) : copy.roughDone, type: 'success' })
    } catch (error) {
      toastManager.add({ title: copy.roughFailed, description: (error as Error).message, type: 'error' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="sticky left-0 flex w-max max-w-full flex-col gap-2 px-4 py-4 text-sm" data-testid="layers-empty">
      <p className="font-medium">{copy.empty}</p>
      <p className="max-w-prose text-muted-foreground text-xs">{copy.emptyBody}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={busy} onClick={() => void start()} data-testid="rough-cut">
          <Clapperboard />
          {copy.rough}
        </Button>
        <Label className="text-xs">
          <Checkbox checked={captions} onCheckedChange={(checked) => setCaptions(checked === true)} />
          {copy.captions}
        </Label>
      </div>
    </div>
  )
}
