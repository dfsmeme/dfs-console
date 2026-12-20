import { PlayerInternals } from '@remotion/player'
import { useContext } from 'react'
import { type AnyComposition, Internals, type VideoConfig } from 'remotion'

export type { AnyComposition, VideoConfig }

export type TSequence = ReturnType<typeof Internals.useSequenceManagerSequences>[number]
export type SequenceRegistry = NonNullable<React.ContextType<typeof Internals.SequenceRegistryContext>>

export const CompositionManagerProvider = Internals.CompositionManagerProvider
export const RemotionRootContexts = Internals.RemotionRootContexts
export const RenderAssetManagerProvider = Internals.RenderAssetManagerProvider
export const TimelineSequenceObserverContext = PlayerInternals.TimelineSequenceObserverContext
export const SequenceManagerProvider = Internals.SequenceManagerProvider
export const SequenceRegistrationContext = Internals.SequenceRegistrationContext
export const SequenceContext = Internals.SequenceContext
export const RemotionContextProvider = Internals.RemotionContextProvider

export function getRegisteredRoot() {
  const registered = Internals.getRoot()
  if (registered) return Promise.resolve(registered)
  return new Promise<React.FC | null>((resolve) => {
    const stop = Internals.waitForRoot((root) => {
      clearTimeout(timer)
      stop()
      resolve(root)
    })
    const timer = setTimeout(() => {
      stop()
      resolve(null)
    }, 3000)
  })
}

export function useRegisteredCompositions() {
  return useContext(Internals.CompositionManager).compositions
}

export function useSequenceRegistry() {
  return useContext(Internals.SequenceRegistryContext)
}

export function useContextsWithPreloads(preloads: Record<string, string>) {
  const contexts = Internals.useRemotionContexts()
  return { ...contexts, preloadContext: preloads }
}

export function resolveCompositionConfig(composition: AnyComposition, signal: AbortSignal): Promise<VideoConfig> {
  const defaultProps = (composition.defaultProps ?? {}) as Record<string, unknown>
  return Promise.resolve().then(() =>
    Internals.resolveVideoConfig({
      compositionId: composition.id,
      compositionWidth: composition.width ?? null,
      compositionHeight: composition.height ?? null,
      compositionFps: composition.fps ?? null,
      compositionDurationInFrames: composition.durationInFrames ?? null,
      calculateMetadata: (composition.calculateMetadata ?? null) as Parameters<
        typeof Internals.resolveVideoConfig
      >[0]['calculateMetadata'],
      signal,
      defaultProps,
      inputProps: defaultProps,
    }),
  )
}
