import { copyOf, ENGINE_NAMES, ENGINES, type Engine, type EngineCandidate, ROOT_ENGINE_DIR } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { SegmentedChoice } from '@/components/segmented-choice'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Radio, RadioGroup } from '@/components/ui/radio-group'
import { failureOf } from '@/lib/failure'
import type { EnginesState } from '../../../shared/api'
import { REMOTION_ENGINE } from '../../../shared/edition'
import { chooseEngineCopy } from '../copy/engines/choose-engine'
import { useCopy } from '../lib/language'
import { chooseEngine, entryUrl, fetchEngineChoices } from './engines'

const ENGINE_OPTIONS = ENGINES.filter((engine) => REMOTION_ENGINE || engine !== 'remotion').map((engine) => ({
  value: engine,
  label: ENGINE_NAMES[engine],
  testId: `engine-${engine}`,
}))

function dirText(dir: string) {
  return dir === ROOT_ENGINE_DIR ? copyOf(chooseEngineCopy).projectRoot : `${dir}/`
}

type Choices =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; candidates: EngineCandidate[] }

export function ChooseEngine({ state }: { state: EnginesState }) {
  const copy = useCopy(chooseEngineCopy)

  const [choices, setChoices] = useState<Choices>({ kind: 'loading' })
  const [dir, setDir] = useState<string | null>(null)
  const [engine, setEngine] = useState<Engine>('hyperframes')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchEngineChoices(state.base, controller.signal).then(
      ({ candidates }) => setChoices({ kind: 'ready', candidates }),
      (failure: unknown) => {
        if (!controller.signal.aborted) setChoices({ kind: 'failed', message: failureOf(failure).text })
      },
    )
    return () => controller.abort()
  }, [state.base])

  if (choices.kind === 'loading') return null
  if (choices.kind === 'failed')
    return (
      <p className="text-destructive-foreground text-sm">
        {copy.cantRead}
        {choices.message}
      </p>
    )

  const pick = (next: string) => {
    setDir(next)
    setError(null)
    const looks = choices.candidates.find((candidate) => candidate.dir === next)?.looks
    if (looks && (REMOTION_ENGINE || looks !== 'remotion')) setEngine(looks)
  }

  const save = async () => {
    if (!dir) return
    setSaving(true)
    setError(null)
    try {
      await chooseEngine(state.base, { engine, dir })
      window.location.replace(entryUrl(state, window.location.search))
    } catch (failure) {
      setError(failureOf(failure).text)
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full flex-col gap-4 text-left" data-testid="choose-engine">
      <div className="flex flex-col gap-1">
        <h2 className="font-medium text-sm">{copy.title}</h2>
        <p className="text-muted-foreground text-sm">{copy.intro}</p>
      </div>
      <RadioGroup
        value={dir ?? ''}
        onValueChange={(value) => pick(String(value))}
        aria-label={copy.dir}
        className="gap-1 rounded-lg border p-1"
      >
        {choices.candidates.map((candidate) => (
          <Label
            key={candidate.dir}
            className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-accent/50"
            data-testid={`engine-dir-${candidate.dir}`}
          >
            <Radio value={candidate.dir} disabled={saving} />
            <span className="min-w-0 flex-1 truncate font-mono text-sm">{dirText(candidate.dir)}</span>
            {candidate.looks ? (
              <Badge variant="secondary">
                {copy.looksLike} {ENGINE_NAMES[candidate.looks]}
              </Badge>
            ) : (
              <span className="text-muted-foreground text-xs">{copy.unknown}</span>
            )}
          </Label>
        ))}
      </RadioGroup>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{copy.engine}</span>
          <SegmentedChoice
            value={engine}
            options={ENGINE_OPTIONS}
            onChange={setEngine}
            label={copy.engine}
            disabled={saving || !dir}
            testId="engine-choice"
          />
        </div>
        <Button onClick={save} disabled={!dir || saving} data-testid="save-engine">
          {saving ? copy.writing : copy.useThis}
        </Button>
      </div>
      {error ? (
        <p className="text-destructive-foreground text-sm" data-testid="choose-engine-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}
