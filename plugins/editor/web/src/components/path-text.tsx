import { pathPieces } from '@dfs/ui/lib/path-pieces'
import { Fragment } from 'react'
import { aroundPath } from '@/lib/path-pieces'

export function PathText({ path }: { path: string }) {
  return pathPieces(path).map((piece) => (
    <Fragment key={piece.end}>
      {piece.end > piece.text.length ? <wbr /> : null}
      <span className="inline-block max-w-full break-all">{piece.text}</span>
    </Fragment>
  ))
}

export function TextWithPath({ text, path }: { text: string; path?: string | null }) {
  const around = path ? aroundPath(text, path) : null
  if (!path || !around) return text
  return (
    <>
      {around.before}
      <PathText path={path} />
      {around.after}
    </>
  )
}
