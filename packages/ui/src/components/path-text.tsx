import { type ComponentProps, Fragment } from 'react'
import { pathPieces, textPieces } from '../lib/path-pieces'
import { cn } from '../lib/utils'

function Pieces({ path, tail = '' }: { path: string; tail?: string }) {
  const pieces = pathPieces(path)
  return pieces.map((piece, index) => (
    <Fragment key={piece.end}>
      {piece.end > piece.text.length ? <wbr /> : null}
      <span className="inline-block max-w-full break-all">
        {piece.text}
        {index === pieces.length - 1 ? tail : null}
      </span>
    </Fragment>
  ))
}

export function PathText({
  path,
  tail,
  className,
  ...props
}: ComponentProps<'code'> & { path: string; tail?: string }) {
  return (
    <code className={cn('font-mono', className)} title={path} {...props}>
      <Pieces path={path} tail={tail} />
    </code>
  )
}

export function Pathed({ text }: { text: string }) {
  return textPieces(text).map((piece) => (
    <Fragment key={piece.end}>{piece.path ? <Pieces path={piece.text} tail={piece.tail} /> : piece.text}</Fragment>
  ))
}
