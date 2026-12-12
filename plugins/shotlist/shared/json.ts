function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  )
}

export function sameJsonValue(a: unknown, b: unknown) {
  return a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}
