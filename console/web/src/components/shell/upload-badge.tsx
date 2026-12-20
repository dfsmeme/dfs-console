import { Button } from '@dfs/ui/components/ui/button'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { Sheet, SheetPopup } from '@dfs/ui/components/ui/sheet'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@dfs/ui/components/ui/sidebar'
import { UploadPanel, type UploadPanelLabels, useUploadBadge } from '@dfs/ui/components/uploads/upload-panel'
import { cn } from '@dfs/ui/lib/utils'
import { CloudUpload } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useDevices } from '@/lib/devices'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { useThreads } from '@/lib/threads'
import { closeUploadsPanel, openUploadsPanel, uploadCenter, useUploadsPanelOpen } from '@/lib/uploads/center'
import { libraryStatus } from '@/lib/uploads/library'
import { uploadBadgeCopy } from '../../copy/components/shell/upload-badge'
import { useCopy } from '../../lib/language'

const LOCAL_DEVICE = 'local'

export function useUploadsRefresh() {
  const running = libraryStatus(useGlobalPlugins())?.state === 'running'
  useEffect(() => {
    if (running) void uploadCenter.refresh()
  }, [running])
}

function useLabels(): UploadPanelLabels {
  const copy = useCopy(uploadBadgeCopy)
  const { devices } = useDevices()
  const { threads } = useThreads()
  return useMemo(
    () => ({
      deviceName: (id) =>
        id === LOCAL_DEVICE ? copy.host : (devices?.find((device) => device.id === id)?.name ?? null),
      threadTitle: (key) => threads?.find((thread) => thread.id === key)?.title ?? null,
    }),
    [copy, devices, threads],
  )
}

function Panel() {
  return <UploadPanel center={uploadCenter} labels={useLabels()} />
}

function Dot({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('size-2 rounded-full bg-destructive', className)} data-upload-failed />
}

const setOpen = (open: boolean) => (open ? openUploadsPanel() : closeUploadsPanel())

export function SidebarUploads() {
  const popup = useRef<HTMLDivElement>(null)
  const { isMobile } = useSidebar()
  const badge = useUploadBadge(uploadCenter)
  const open = useUploadsPanelOpen()
  if (isMobile || (!badge.shown && !open)) return null
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:items-center">
      <SidebarMenuItem>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <SidebarMenuButton tooltip={badge.hint} aria-label={badge.hint} data-upload-badge className="relative" />
            }
          >
            <CloudUpload aria-hidden="true" className={badge.active ? 'text-primary' : 'text-muted-foreground'} />
            <span className="tabular-nums">{badge.text}</span>
            {badge.failed ? (
              <Dot className="ms-auto group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:end-1 group-data-[collapsible=icon]:top-1" />
            ) : null}
          </PopoverTrigger>
          <PopoverPopup
            ref={popup}
            initialFocus={popup}
            layerClassName="z-40"
            side="right"
            align="end"
            sideOffset={8}
            className="w-[420px] max-w-[calc(100vw-2rem)] [&_[data-slot=popover-viewport]]:p-0"
          >
            <div className="flex max-h-[min(560px,calc(100dvh-4rem))] flex-col">
              <Panel />
            </div>
          </PopoverPopup>
        </Popover>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function MobileUploadsButton() {
  const badge = useUploadBadge(uploadCenter)
  if (!badge.shown) return null
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={badge.hint}
      title={badge.hint}
      className="relative"
      onClick={openUploadsPanel}
      data-upload-badge
    >
      <CloudUpload className={badge.active ? 'text-primary' : undefined} />
      {badge.failed ? <Dot className="absolute end-1 top-1" /> : null}
    </Button>
  )
}

export function MobileUploadsSheet() {
  const popup = useRef<HTMLDivElement>(null)
  const open = useUploadsPanelOpen()
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetPopup
        ref={popup}
        initialFocus={popup}
        layerClassName="z-40"
        side="bottom"
        showCloseButton={false}
        className="max-h-[80dvh] outline-none"
      >
        <div className="flex min-h-0 flex-col">
          <Panel />
        </div>
      </SheetPopup>
    </Sheet>
  )
}
