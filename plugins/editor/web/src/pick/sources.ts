export interface JsxSource {
  fileName: string
  lineNumber: number
  columnNumber: number
}

const sources = new WeakMap<object, JsxSource>()

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

export function recordSource(props: unknown, source: unknown) {
  if (!isObject(props) || !isObject(source)) return
  const { fileName, lineNumber, columnNumber } = source as Partial<JsxSource>
  if (typeof fileName !== 'string' || typeof lineNumber !== 'number') return
  sources.set(props, { fileName, lineNumber, columnNumber: typeof columnNumber === 'number' ? columnNumber : 1 })
}

export function sourceOf(props: unknown): JsxSource | null {
  return isObject(props) ? (sources.get(props) ?? null) : null
}
