export function pathPieces(path: string) {
  let end = 0
  return (path.match(/[^/]*\/+|[^/]+$/g) ?? []).map((text) => {
    end += text.length
    return { text, end }
  })
}
