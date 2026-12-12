export interface BandSpan {
  key: string
  from: number
  to: number
}

export interface BandPart<S extends BandSpan, P> {
  key: string
  from: number
  to: number
  entry: P
  span: S
}

export function bandParts<S extends BandSpan, P>(
  spans: readonly S[],
  entriesOf: (span: S) => readonly P[],
  snap: (at: number) => number = (at) => at,
): BandPart<S, P>[] {
  return spans.flatMap((span) => {
    const entries = entriesOf(span)
    if (!entries.length) return []
    const step = (span.to - span.from) / entries.length
    return entries.map((entry, index) => ({
      key: entries.length > 1 ? `${span.key}~${index}` : span.key,
      from: index === 0 ? span.from : snap(span.from + step * index),
      to: index === entries.length - 1 ? span.to : snap(span.from + step * (index + 1)),
      entry,
      span,
    }))
  })
}

export function bandGroups<S extends BandSpan, P>(parts: readonly BandPart<S, P>[], idOf: (entry: P) => string) {
  const groups: BandPart<S, P>[][] = []
  let previous: BandPart<S, P> | null = null
  for (const part of parts) {
    const group = groups.at(-1)
    if (group && previous && idOf(previous.entry) === idOf(part.entry) && previous.to >= part.from) group.push(part)
    else groups.push([part])
    previous = part
  }
  return groups
}
