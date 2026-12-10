import { useEffect, useRef, useState } from 'react'
import { type AnyComposition, resolveCompositionConfig } from '@/remotion/internals'

export interface ResolvedConfig {
  width: number
  height: number
  fps: number
  durationInFrames: number
  props: Record<string, unknown>
}

export type ResolveState =
  | { status: 'loading'; compositionId: string }
  | { status: 'ready'; compositionId: string; config: ResolvedConfig }
  | { status: 'error'; compositionId: string; error: Error }

const identities = new WeakMap<object, number>()
let nextIdentity = 1

function identity(value: unknown) {
  if (typeof value !== 'object' && typeof value !== 'function') return String(value)
  if (value === null) return 'null'
  let id = identities.get(value)
  if (id === undefined) {
    id = nextIdentity++
    identities.set(value, id)
  }
  return `#${id}`
}

function propsSignature(props: unknown) {
  try {
    return JSON.stringify(props) ?? ''
  } catch {
    return identity(props)
  }
}

function signature(composition: AnyComposition) {
  return [
    composition.id,
    composition.width,
    composition.height,
    composition.fps,
    composition.durationInFrames,
    identity(composition.calculateMetadata),
    propsSignature(composition.defaultProps),
  ].join('|')
}

function sameConfig(a: ResolvedConfig, b: ResolvedConfig) {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.fps === b.fps &&
    a.durationInFrames === b.durationInFrames &&
    propsSignature(a.props) === propsSignature(b.props)
  )
}

export function useResolvedConfig(composition: AnyComposition | null): ResolveState | null {
  const key = composition ? signature(composition) : null
  const [state, setState] = useState<ResolveState | null>(null)
  const compositionRef = useRef(composition)
  compositionRef.current = composition

  useEffect(() => {
    const target = compositionRef.current
    if (!key || !target) return
    const controller = new AbortController()
    setState((prev) =>
      prev && prev.compositionId === target.id ? prev : { status: 'loading', compositionId: target.id },
    )
    resolveCompositionConfig(target, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return
        const config: ResolvedConfig = {
          width: value.width,
          height: value.height,
          fps: value.fps,
          durationInFrames: value.durationInFrames,
          props: value.props ?? {},
        }
        setState((prev) =>
          prev?.status === 'ready' && prev.compositionId === target.id && sameConfig(prev.config, config)
            ? prev
            : { status: 'ready', compositionId: target.id, config },
        )
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          compositionId: target.id,
          error: error instanceof Error ? error : new Error(String(error)),
        })
      })
    return () => controller.abort()
  }, [key])

  if (!composition || !state || state.compositionId !== composition.id) {
    return composition ? { status: 'loading', compositionId: composition.id } : null
  }
  return state
}
