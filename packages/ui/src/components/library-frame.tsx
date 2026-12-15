import { type ReactNode, type RefObject, useRef } from 'react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import { useWidth } from '../lib/use-width'
import { cn } from '../lib/utils'
import { ScrollArea } from './ui/scroll-area'
import { Sheet, SheetPopup } from './ui/sheet'

export const NAV_INLINE_WIDTH = 880
export const SIDE_INLINE_WIDTH = 900

const ASIDE = 'bg-[color-mix(in_oklab,var(--background),var(--color-slate-500)_8%)]'

export interface LibraryLayout {
  nav: boolean
  side: boolean
}

export function layoutOf(width: number): LibraryLayout {
  return { nav: width >= NAV_INLINE_WIDTH, side: width >= SIDE_INLINE_WIDTH }
}

export function useLibraryLayout(ref: RefObject<HTMLElement | null>): LibraryLayout {
  return layoutOf(useWidth(ref) || window.innerWidth)
}

export function LibraryFrame({
  frameRef,
  layout,
  nav,
  navOpen,
  onNavOpenChange,
  toolbar,
  children,
  bar,
  side,
  sideLabel,
  onSideClose,
}: {
  frameRef: RefObject<HTMLDivElement | null>
  layout: LibraryLayout
  nav: ReactNode
  navOpen: boolean
  onNavOpenChange: (open: boolean) => void
  toolbar: ReactNode
  children: ReactNode
  bar?: ReactNode
  side: ReactNode | null
  sideLabel: string
  onSideClose: () => void
}) {
  const copy = useCopy(libraryShellCopy)
  const sheet = useRef<HTMLDivElement>(null)
  return (
    <div ref={frameRef} className="flex min-h-0 flex-1" data-library-frame>
      {layout.nav ? (
        <nav className={cn('flex w-54 shrink-0 flex-col', ASIDE)} aria-label={copy.filters} data-library-nav="inline">
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-3 p-2">{nav}</div>
          </ScrollArea>
        </nav>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        {toolbar}
        {children}
        {bar}
      </div>
      {layout.side && side ? (
        <aside className={cn('flex w-[clamp(320px,30%,440px)] shrink-0 flex-col', ASIDE)} aria-label={sideLabel}>
          {side}
        </aside>
      ) : null}
      {layout.nav ? null : (
        <Sheet open={navOpen} onOpenChange={onNavOpenChange}>
          <SheetPopup side="left" className="w-72 max-w-[85vw]" aria-label={copy.filters} data-library-nav="sheet">
            <ScrollArea className="min-h-0 flex-1" overscrollContain>
              <div className="flex flex-col gap-3 p-2 pt-12">{nav}</div>
            </ScrollArea>
          </SheetPopup>
        </Sheet>
      )}
      {layout.side ? null : (
        <Sheet
          open={side !== null}
          onOpenChange={(open) => {
            if (!open) onSideClose()
          }}
        >
          <SheetPopup
            ref={sheet}
            initialFocus={sheet}
            side="right"
            showCloseButton={false}
            className="w-full max-w-none border-s-0 outline-none"
            aria-label={sideLabel}
          >
            {side}
          </SheetPopup>
        </Sheet>
      )}
    </div>
  )
}
