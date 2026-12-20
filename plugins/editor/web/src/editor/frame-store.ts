import { useEffect, useState } from 'react'
import { viewOwner } from '@/lib/app-url'
import { readStored } from '@/lib/storage'
import { createValueStore, type ValueStore } from '@/lib/value-store'
import { frameKeyOf, writeMemory } from './frame-memory'
import { clampFrame } from './timecode'

export type FrameStore = ValueStore<number>

export function useFrameStore(project: string, composition: string, durationInFrames = Infinity) {
  const key = frameKeyOf(project, composition, viewOwner())
  const [store] = useState(() => createValueStore(clampFrame(Number(readStored(key) ?? 0), durationInFrames)))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      clearTimeout(timer)
      timer = undefined
      writeMemory(key, String(store.get()))
    }
    const unsubscribe = store.subscribe(() => {
      timer ??= setTimeout(save, 1000)
    })
    window.addEventListener('pagehide', save)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [key, store])
  return store
}
