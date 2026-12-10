export interface ParsedCliArgs {
  flags: Record<string, string | null>
  repeated: Record<string, string[]>
  positionals: string[]
}

export function tokenizeCliArgs(input: string | undefined): string[] {
  if (!input) return []
  const tokens: string[] = []
  let current = ''
  let quote: "'" | '"' | undefined
  let quoted = false

  for (let index = 0; index < input.length; index++) {
    const char = input[index] as string
    if (quote) {
      if (char === quote) {
        quote = undefined
        quoted = true
      } else if (char === '\\' && quote === '"') {
        const next = input[index + 1]
        if (next !== undefined && ['"', '\\', '$', '`'].includes(next)) {
          current += next
          index++
        } else {
          current += char
        }
      } else {
        current += char
      }
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      quoted = true
    } else if (/\s/.test(char)) {
      if (current || quoted) {
        tokens.push(current)
        current = ''
        quoted = false
      }
    } else if (char === '\\') {
      const next = input[index + 1]
      if (next !== undefined && /[\s'"]/.test(next)) {
        current += next
        index++
      } else {
        current += char
      }
    } else {
      current += char
    }
  }
  if (current || quoted) tokens.push(current)
  return tokens
}

export function parseCliArgs(tokens: readonly string[]): ParsedCliArgs {
  const flags: Record<string, string | null> = {}
  const repeated: Record<string, string[]> = {}
  const positionals: string[] = []
  const record = (name: string, value: string | null) => {
    flags[name] = value
    if (value !== null) repeated[name] = [...(repeated[name] ?? []), value]
  }
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index] as string
    if (token === '--') {
      positionals.push(...tokens.slice(index + 1))
      break
    }
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }
    const rest = token.slice(2)
    const equals = rest.indexOf('=')
    if (equals !== -1) {
      record(rest.slice(0, equals), rest.slice(equals + 1))
      continue
    }
    const next = tokens[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      record(rest, next)
      index++
    } else {
      record(rest, null)
    }
  }
  return { flags, repeated, positionals }
}
