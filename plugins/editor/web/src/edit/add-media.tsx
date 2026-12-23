import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { useCopy } from '@dfs/ui/lib/language'
import { AudioLines, Image, Video } from 'lucide-react'
import type { ProjectAssetsState } from '../../../shared/api'
import { mediaKindOfPath } from '../../../shared/media-files'
import { AreaEmpty } from '../components/area-empty'
import { PathText } from '../components/path-text'
import { layersCopy } from '../copy/edit/layers'

const ICONS = { video: <Video />, image: <Image />, audio: <AudioLines /> }

export function AddMedia({
  open,
  assets,
  onPick,
  onClose,
}: {
  open: boolean
  assets: ProjectAssetsState | null
  onPick: (src: string) => void
  onClose: () => void
}) {
  const copy = useCopy(layersCopy)
  const files = (assets?.entries ?? []).flatMap(({ publicPath }) => {
    const kind = publicPath ? mediaKindOfPath(publicPath) : null
    return publicPath && kind ? [{ src: publicPath, kind }] : []
  })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogPopup className="max-w-md" data-testid="add-media">
        <DialogHeader>
          <DialogTitle>{copy.chooseMedia}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {files.length ? (
            <ul className="flex flex-col gap-0.5">
              {files.map(({ src, kind }) => (
                <li key={src}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0"
                    onClick={() => onPick(src)}
                    data-testid="add-media-file"
                  >
                    {ICONS[kind]}
                    <PathText path={src} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <AreaEmpty icon={<Image />} title={copy.noMedia} description={copy.noMediaBody} />
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}
