import { useTheme } from '@dfs/ui/components/theme-provider'
import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { Moon, Sun } from 'lucide-react'
import { ICON_SM_GHOST_AT_END } from '@/lib/ghost-edge'
import { embedded } from '@/lib/host'
import { themeToggleCopy } from '../copy/components/theme-toggle'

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
