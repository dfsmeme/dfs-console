import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { RefPicker, RefPickerHost } from '@dfs/ui/components/ref-picker'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { BookOpen, ChevronRight, ImagePlus, Lightbulb, X } from 'lucide-react'
import { useState } from 'react'
import { MATERIAL_TEXT_LIMIT, SUPPLEMENT_ASSETS_LIMIT, type TopicView } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { researchCopy } from '../copy/research'
import { addSupplement, useTopic } from '../lib/api'
import { useDraft } from '../lib/draft'
import { go, type View } from '../lib/view-state'
import { HandOff, useAction } from '../parts'
import { TopicBar } from '../topic-bar'
import { FoldersDialog } from './folders'
import { MaterialCard } from './material'
import { MissingTopic } from './topic'

const GROUPS = ['pending', 'used', 'dropped'] as const

interface SupplementDraft {
  text: string
  assets: { id: string; name: string }[]
}

function Supplement({ topic, onAdded }: { topic: TopicView; onAdded: () => void }) {
  const copy = useCopy(researchCopy)
  const { busy, run } = useAction()
  const [draft, setDraft] = useDraft<SupplementDraft>(`supplement:${topic.projectId}`)
  const { text, assets } = draft ?? { text: '', assets: [] }
  const set = (next: SupplementDraft) => setDraft(next.text || next.assets.length ? next : null)
  const add = () =>
    run('add', copy.addFailed, async () => {
      await addSupplement(
        topic,
        text,
        assets.map((asset) => asset.id),
      )
      setDraft(null)
      onAdded()
    })
  return (
    <section className="flex flex-col gap-2" aria-label={copy.supplement}>
      <h2 className="font-semibold text-sm">{copy.supplement}</h2>
      <Textarea
        value={text}
        maxLength={MATERIAL_TEXT_LIMIT}
        placeholder={copy.supplementHint}
        aria-label={copy.supplement}
        onChange={(event) => set({ text: event.target.value, assets })}
        className="[&_textarea]:max-h-44"
        data-testid="supplement-text"
      />
      {assets.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {assets.map((asset) => (
            <li key={asset.id}>
              <Button
                variant="secondary"
                size="xs"
                aria-label={copy.removeAsset(asset.name)}
                onClick={() => set({ text, assets: assets.filter((each) => each.id !== asset.id) })}
                data-testid="supplement-asset"
              >
                <span className="max-w-48 truncate">{asset.name}</span>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <RefPicker
          title={copy.pickAsset}
          disabled={assets.length >= SUPPLEMENT_ASSETS_LIMIT}
          onPick={(picked) => {
            if (picked.kind !== 'asset' || assets.some((asset) => asset.id === picked.assetId)) return
            set({ text, assets: [...assets, { id: picked.assetId, name: picked.name }] })
          }}
          trigger={
            <Button size="sm" variant="outline" data-testid="supplement-pick">
              <ImagePlus />
              {copy.pickAsset}
            </Button>
          }
        />
        <BusyButton
          size="sm"
          className="ms-auto"
          loading={busy === 'add'}
          disabled={!text.trim() && !assets.length}
          onClick={add}
          data-testid="supplement-add"
        >
          {copy.add}
        </BusyButton>
      </div>
    </section>
  )
}

function Materials({ topic, onChanged }: { topic: TopicView; onChanged: () => void }) {
  const copy = useCopy(researchCopy)
  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {topic.materials.length ? null : <p className="text-muted-foreground text-sm">{copy.empty}</p>}
      {GROUPS.map((group) => {
        const materials = topic.materials.filter((material) => material.state === group)
        if (!materials.length) return null
        return (
          <section key={group} className="flex flex-col gap-2" data-testid={`materials-${group}`}>
            <h2 className="flex items-center gap-2 font-semibold text-base">
              {copy.groups[group]} <span className="font-normal text-muted-foreground">{materials.length}</span>
            </h2>
            <ul className="grid grid-cols-1 gap-3 @min-[720px]:grid-cols-2 [&>li:only-child]:col-span-full">
              {materials.map((material) => (
                <MaterialCard key={material.id} project={topic.projectId} material={material} onChanged={onChanged} />
              ))}
            </ul>
          </section>
        )
      })}
      {topic.otherMaterials ? (
        <p className="text-muted-foreground text-xs">{copy.others(topic.otherMaterials)}</p>
      ) : null}
    </div>
  )
}

export function ResearchPage({ view, project }: { view: View; project: string }) {
  const copy = useCopy(researchCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useTopic(project)
  const [folders, setFolders] = useState(false)
  const topic = data?.topic ?? null
  if (data && !topic) return <MissingTopic view={view} projectName={data.projectName} />
  const selected = topic?.outlines.find((outline) => outline.id === topic.selected)
  return (
    <RefPickerHost projectId={project} files={false}>
      <TopicBar view={view} name={topic?.projectName ?? null}>
        <Button variant="outline" size="sm" onClick={() => setFolders(true)} data-testid="notes">
          <BookOpen />
          {copy.notes}
        </Button>
        {topic && selected ? (
          <HandOff topic={topic} kind="research" primary={!topic.materials.some((each) => each.state === 'used')} />
        ) : null}
      </TopicBar>
      {!topic ? (
        error ? (
          <AreaFailure title={common.loadFailed} message={error} onRetry={reload} testId="topic-failed" />
        ) : (
          <LoadingArea title={common.loading} />
        )
      ) : !selected ? (
        <EmptyArea data-testid="need-outline">
          <EmptyIntro icon={<Lightbulb />} title={copy.needOutline} description={copy.needOutlineText} />
          <EmptyContent>
            <Button size="lg" onClick={() => go({ section: 'topics', topic: project })}>
              {copy.toOutlines}
            </Button>
          </EmptyContent>
        </EmptyArea>
      ) : (
        <main ref={keepFocus} tabIndex={-1} className="@container min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 items-start gap-6 p-4 [overflow-wrap:anywhere] @min-[960px]:grid-cols-[minmax(17rem,20rem)_minmax(0,1fr)]">
            <div className="flex flex-col gap-4">
              <section className="flex flex-col gap-2 border-b pb-4 text-sm">
                <p className="font-medium text-success-foreground text-sm">{copy.outline(selected.number)}</p>
                <h2 className="font-semibold">{selected.outline.title}</h2>
                <details className="group">
                  <summary className="flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground">
                    <ChevronRight className="size-4 group-open:rotate-90" />
                    {copy.evidence}
                  </summary>
                  <ol className="mt-3 flex list-decimal flex-col gap-3 ps-5">
                    {selected.outline.sections.map((section) => (
                      <li key={section.point}>
                        <p>{section.point}</p>
                        <p className="mt-1 border-s-2 ps-2 text-muted-foreground">{section.evidence}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              </section>
              <Supplement key={topic.projectId} topic={topic} onAdded={reload} />
            </div>
            <Materials topic={topic} onChanged={reload} />
          </div>
        </main>
      )}
      <FoldersDialog open={folders} onClose={() => setFolders(false)} />
    </RefPickerHost>
  )
}
