import { Maximize, Minimize } from 'lucide-react'
import { fullscreenButtonCopy } from '../copy/components/fullscreen-button'
import type { Fullscreen } from '../lib/fullscreen'
import { useCopy } from '../lib/language'
import { Button } from './ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip'

export function FullscreenButton({ fullscreen, disabled }: { fullscreen: Fullscreen; disabled?: boolean }) {
  const copy = useCopy(fullscreenButtonCopy)

  if (!fullscreen.supported) return null
  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={fullscreen.active ? copy.exit : copy.enter}
      disabled={disabled}
      onClick={fullscreen.toggle}
      data-player-fullscreen
    >
      {fullscreen.active ? <Minimize /> : <Maximize />}
    </Button>
  )
  return (
    <Tooltip>
      {disabled ? (
        <TooltipTrigger render={<span className="inline-flex" data-slot="disabled-hint" />}>{button}</TooltipTrigger>
      ) : (
        <TooltipTrigger render={button} />
      )}
      <TooltipPopup>{fullscreen.active ? copy.exitHint : copy.enterHint}</TooltipPopup>
    </Tooltip>
  )
}
