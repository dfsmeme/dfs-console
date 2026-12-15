import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@dfs/ui/components/ui/breadcrumb'
import { Separator } from '@dfs/ui/components/ui/separator'
import { cn } from '@dfs/ui/lib/utils'
import { Fragment, type ReactNode } from 'react'
import { type PageActionItem, PageActions } from '@/components/shell/page-actions'
import { Link } from '@/lib/router'
import { contentHeaderCopy } from '../../copy/components/shell/content-header'
import { useCopy } from '../../lib/language'

export interface Crumb {
  label: string
  to?: string
}

export function PathRow({
  crumbs,
  leading,
  actions = [],
  tall = false,
}: {
  crumbs: Crumb[]
  leading?: ReactNode
  actions?: readonly PageActionItem[]
  tall?: boolean
}) {
  const copy = useCopy(contentHeaderCopy)

  return (
    <div className={cn('flex shrink-0 items-center gap-2.5 border-b px-4', tall ? 'h-14' : 'h-12')} data-path-bar>
      {leading}
      <Breadcrumb aria-label={copy.location} className="min-w-0 flex-1" data-path-row>
        <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-1.5">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1
            return (
              <Fragment
                key={crumbs
                  .slice(0, index + 1)
                  .map((item) => item.label)
                  .join('/')}
              >
                {index > 0 ? <BreadcrumbSeparator className="[&>svg]:size-3.5" /> : null}
                <BreadcrumbItem className={cn('min-w-0', !last && 'shrink-[2]')}>
                  {last ? (
                    <BreadcrumbPage className="truncate font-medium">{crumb.label}</BreadcrumbPage>
                  ) : crumb.to ? (
                    <BreadcrumbLink className="truncate" render={<Link to={crumb.to} />}>
                      {crumb.label}
                    </BreadcrumbLink>
                  ) : (
                    <span className="truncate">{crumb.label}</span>
                  )}
                </BreadcrumbItem>
              </Fragment>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>
      <PageActions actions={actions} />
    </div>
  )
}

export function ContentPage({
  title,
  showTitle = false,
  leading,
  fill,
  children,
}: {
  title: string
  showTitle?: boolean
  leading?: ReactNode
  fill?: boolean
  children: ReactNode
}) {
  const heading = (
    <h1 className={showTitle ? 'font-heading font-semibold text-foreground text-xl leading-7' : 'sr-only'}>{title}</h1>
  )
  const header = showTitle || leading
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header ? (
        <>
          <header
            className={cn(
              'flex shrink-0 flex-col gap-3 px-4 pt-4 pb-4 sm:flex-row sm:justify-end sm:gap-6 md:pt-5',
              showTitle ? 'sm:items-start' : 'sm:items-center',
            )}
          >
            <div className="flex min-w-0 flex-1 items-start gap-1">
              {leading}
              <div className="min-w-0 flex-1">{heading}</div>
            </div>
          </header>
          <Separator />
        </>
      ) : (
        heading
      )}
      <div className={cn('min-h-0 flex-1', fill ? 'flex' : 'overflow-y-auto')} data-content-page-body>
        {children}
      </div>
    </div>
  )
}
