import type { Plugin } from 'vite'

export const REMOTION_PACKAGE = /^(?:remotion|@remotion\/[^/]+)(?:\/.*)?$/

const STUB_PREFIX = '\0without-remotion:'

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

export function stubSource(names: readonly string[]) {
  const named = names.filter((name) => name !== 'default' && IDENTIFIER.test(name))
  return [
    'const stub = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : stub), apply: () => stub, construct: () => stub })',
    'export default stub',
    ...named.map((name) => `export const ${name} = stub`),
  ].join('\n')
}

export function withoutRemotion(): Plugin {
  return {
    name: 'without-remotion',
    enforce: 'pre',
    resolveId(id) {
      return REMOTION_PACKAGE.test(id) ? `${STUB_PREFIX}${id}` : null
    },
    async load(id) {
      if (!id.startsWith(STUB_PREFIX)) return null
      const specifier = id.slice(STUB_PREFIX.length)
      const names = Object.keys((await import(specifier)) as Record<string, unknown>)
      return stubSource(names)
    },
  }
}

export const REMOTION_CODE_MARKERS = [
  'Remotion requires React.createContext',
  'dontThrowIfOutsideOfRemotion',
  'Remotion version mismatch',
]
