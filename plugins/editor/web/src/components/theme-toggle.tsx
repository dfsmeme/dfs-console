import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/components/theme-provider'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip'
import { ICON_SM_GHOST_AT_END } from '@/lib/ghost-edge'
import { embedded } from '@/lib/host'
import { themeToggleCopy } from '../copy/components/theme-toggle'
import { useCopy } from '../lib/language'

export function ThemeToggle() {
  const copy = useCopy(themeToggleCopy)

  const { resolvedTheme, setTheme } = useTheme()
  const dark = resolvedTheme === 'dark'
  const label = dark ? copy.toLight : copy.toDark
  if (embedded) return null
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={ICON_SM_GHOST_AT_END}
            aria-label={label}
            onClick={() => setTheme(dark ? 'light' : 'dark')}
          />
        }
      >
        {dark ? <Sun /> : <Moon />}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  )
}
