import type { ReactNode } from 'react'
import { EmptyArea } from '@/components/empty-area'
import { ContentFrame } from '@/components/shell/app-shell'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Link } from '@/lib/router'
import { missingPageCopy } from '../copy/components/missing-page'
import { useCopy } from '../lib/language'

export function MissingContent({ title, description, icon }: { title: string; description: string; icon: ReactNode }) {
  const copy = useCopy(missingPageCopy)

  return (
    <EmptyArea>
      <Empty data-missing-page>
        <EmptyHeader>
          <EmptyMedia variant="icon">{icon}</EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{title}</EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="lg" render={<Link to="/" />}>
            {copy.backToProjects}
          </Button>
        </EmptyContent>
      </Empty>
    </EmptyArea>
  )
}

export function MissingPage({ title, description, icon }: { title: string; description: string; icon: ReactNode }) {
  return (
    <ContentFrame crumbs={[{ label: title }]}>
      <MissingContent title={title} description={description} icon={icon} />
    </ContentFrame>
  )
}
