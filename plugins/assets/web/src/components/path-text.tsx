import { Fragment } from 'react'
import { useHome } from '@/lib/api'
import { tildePath } from '@/lib/browse-path'
import { pathPieces } from '@/lib/path-pieces'
import { cn } from '@/lib/utils'

export function PathText({ path, className, ...props }: React.ComponentProps<'code'> & { path: string }) {
  const shown = tildePath(path, useHome())
  return (
    <code className={cn('font-mono', className)} title={shown} {...props}>
      {pathPieces(shown).map((piece) => (
        <Fragment key={piece.end}>
          {piece.end > piece.text.length ? <wbr /> : null}
          <span className="inline-block max-w-full break-all">{piece.text}</span>
        </Fragment>
      ))}
    </code>
  )
}
