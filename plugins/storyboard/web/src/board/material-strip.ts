export function stripLayout(count: number) {
  return { shown: Math.min(count, 4), rest: count > 4 ? count - 3 : 0 }
}
