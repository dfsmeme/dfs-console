import { copyOf, listSeparator } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { acceptsFile, isFileDrag } from '@dfs/ui/lib/file-drop-guard'
import { cn } from '@dfs/ui/lib/utils'
import { type DragEvent, type ReactNode, type RefCallback, useState } from 'react'
import { fileDropAreaCopy } from '../copy/components/file-drop-area'

function movedWithin(event: DragEvent<HTMLElement>) {
  const related = event.relatedTarget
  return related instanceof Node && event.currentTarget.contains(related)
}

export function FileDropArea({
  accept,
  multiple = false,
  disabled = false,
  onFiles,
  className,
  children,
  ...props
}: {
  accept: string
  multiple?: boolean
  disabled?: boolean
  onFiles: (files: File[]) => void
  className?: string
  children: ReactNode
  ref?: RefCallback<HTMLElement>
  tabIndex?: number
  'aria-label'?: string
} & Record<`data-${string}`, string | number | boolean | undefined>) {
  const [active, setActive] = useState(false)
  const takes = (event: DragEvent<HTMLElement>) => !disabled && isFileDrag(event.dataTransfer.types)
  const handlers = {
    onDragEnter: (event: DragEvent<HTMLElement>) => {
      if (!takes(event)) return
      event.preventDefault()
      setActive(true)
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!takes(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setActive(true)
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!takes(event) || movedWithin(event)) return
      setActive(false)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!takes(event)) return
      event.preventDefault()
      setActive(false)
      const dropped = [...event.dataTransfer.files]
      const fits = dropped.filter((file) => acceptsFile(accept, file))
      const refused = dropped.filter((file) => !fits.includes(file))
      if (refused.length)
        toastManager.add({
          type: 'warning',
          title: copyOf(fileDropAreaCopy).notAccepted(refused.map((file) => file.name).join(listSeparator())),
        })
      if (!multiple && fits.length > 1) toastManager.add({ type: 'info', title: copyOf(fileDropAreaCopy).oneOnly })
      const taken = multiple ? fits : fits.slice(0, 1)
      if (taken.length) onFiles(taken)
    },
  }
  return (
    <section
      {...props}
      data-file-drop-active={active || undefined}
      className={cn(
        'rounded-xl outline-2 outline-transparent outline-offset-4 outline-dashed transition-[outline-color]',
        active && 'outline-foreground/32',
        className,
      )}
      {...handlers}
    >
      {children}
    </section>
  )
}
