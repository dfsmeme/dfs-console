import { createRequire } from 'node:module'

export function hyperframesRuntime() {
  return createRequire(import.meta.url).resolve('@hyperframes/core/runtime')
}
