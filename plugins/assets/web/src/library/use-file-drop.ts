import { type DeviceSelection, droppedAssets } from '@dfs/ui/lib/asset-scan'
import { useEffect, useRef, useState } from 'react'

function hasFiles(event: DragEvent) {
  return [...(event.dataTransfer?.types ?? [])].includes('Files')
}

export function useFileDrop(onFiles: (files: DeviceSelection) => void) {
  const [depth, setDepth] = useState(0)
  const handler = useRef(onFiles)
  handler.current = onFiles
  useEffect(() => {
    const enter = (event: DragEvent) => {
      if (hasFiles(event)) setDepth((count) => count + 1)
    }
    const leave = (event: DragEvent) => {
      if (hasFiles(event)) setDepth((count) => Math.max(0, count - 1))
    }
    const over = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDepth(0)
      void droppedAssets(event.dataTransfer).then((selection) => handler.current(selection))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return depth > 0
}
