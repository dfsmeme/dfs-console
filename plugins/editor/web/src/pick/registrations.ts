import { type JsxSource, sourceOf } from '@/pick/sources'
import { type Fiber, isHostFiber, walkFibers } from './fiber'
import { ownSequenceId, sequenceIdOf } from './layers'

export interface RegistrationSources {
  sequences: ReadonlyMap<string, JsxSource>
  media: ReadonlyMap<string, JsxSource>
}

export const NO_SOURCES: RegistrationSources = { sequences: new Map(), media: new Map() }

export function mediaKey(parent: string | null, src: string) {
  return `${parent ?? ''}|${src}`
}

interface WalkContext {
  parent: string | null
}

export function registrationSources(root: Fiber | null): RegistrationSources {
  const sequences = new Map<string, JsxSource>()
  const media = new Map<string, JsxSource>()
  if (!root) return { sequences, media }
  walkFibers<WalkContext>(root, { parent: null }, (fiber, context) => {
    const provided = sequenceIdOf(fiber)
    const source = isHostFiber(fiber) ? null : sourceOf(fiber.memoizedProps)
    if (source) {
      const own = ownSequenceId(fiber)
      if (own && !sequences.has(own)) sequences.set(own, source)
      const src = (fiber.memoizedProps as { src?: unknown } | null)?.src
      if (typeof src === 'string' && src) {
        const key = mediaKey(own ?? context.parent, src)
        if (!media.has(key)) media.set(key, source)
      }
    }
    return { parent: provided ?? context.parent }
  })
  return { sequences, media }
}

export function sameSource(a: JsxSource | null, b: JsxSource | null) {
  return (
    a !== null &&
    b !== null &&
    a.fileName === b.fileName &&
    a.lineNumber === b.lineNumber &&
    a.columnNumber === b.columnNumber
  )
}

export function sourceKey(source: JsxSource | null) {
  return source ? `${source.fileName}:${source.lineNumber}:${source.columnNumber}` : null
}
