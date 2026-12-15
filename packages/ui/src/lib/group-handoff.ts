export function groupHandoff(prefix: string, ids: readonly string[]) {
  const sorted = [...ids].sort().join(',')
  let hash = 0xcbf29ce484222325n
  for (const char of sorted) hash = BigInt.asUintN(64, (hash ^ BigInt(char.charCodeAt(0))) * 0x100000001b3n)
  return `${prefix}-${hash.toString(16)}`
}
