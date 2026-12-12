import { Sheet, SheetPopup } from '@dfs/ui/components/ui/sheet'
import { UploadPanel, UploadProgressLine, useUploadSnapshot } from '@dfs/ui/components/uploads/upload-panel'
import { useRef, useSyncExternalStore } from 'react'
import { uploadClient } from '@/lib/upload-client'

const NO_LABELS = { deviceName: () => null }

export function StandaloneUploads() {
  if (uploadClient.embedded) return null
  return <StandalonePanel />
}

function StandalonePanel() {
  const open = useSyncExternalStore(uploadClient.subscribeOpen, () => uploadClient.open)
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Sheet open={open} onOpenChange={(next) => uploadClient.setOpen(next)}>
      <SheetPopup
        layerClassName="z-40"
        ref={popup}
        initialFocus={popup}
        side="right"
        showCloseButton={false}
        className="max-w-[420px] outline-none"
      >
        <div className="flex min-h-0 flex-1 flex-col pt-2">
          <UploadPanel center={uploadClient.center} labels={NO_LABELS} />
        </div>
      </SheetPopup>
    </Sheet>
  )
}

export function useHasUploads() {
  const snapshot = useUploadSnapshot(uploadClient.center)
  return snapshot.batches.some((batch) => batch.state !== 'done' || batch.counts.failed > 0)
}

export function UploadsLine() {
  return <UploadProgressLine center={uploadClient.center} onView={() => uploadClient.showPanel()} />
}
