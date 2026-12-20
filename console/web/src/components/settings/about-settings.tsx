import { LOCALES } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { ExternalLink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { NoticePoints } from '@/components/notice-dialog'
import { ABOUT_COPY, filterPackages, hasElectron, licenseParagraphs, useThirdParty } from '@/lib/about'
import { useLanguage } from '@/lib/language'
import licenseText from '../../../../../LICENSE?raw'
import { RELEASE_BUILD } from '../../../../shared/edition'
import { aboutSettingsCopy } from '../../copy/components/settings/about-settings'
import { useCopy } from '../../lib/language'
import { SettingsRow, SettingsSection } from './settings-layout'

const LICENSE_PARAGRAPHS = licenseParagraphs(licenseText)

function OutLink({ label, url }: { label: string; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-foreground text-xs underline-offset-2 hover:underline"
    >
      {label}
      <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  )
}

export function AboutSettingsPanel() {
  const tx = useCopy(aboutSettingsCopy)

  const language = useLanguage()
  const copy = ABOUT_COPY[language]
  const { file, error, retry } = useThirdParty()
  const [query, setQuery] = useState('')
  const packages = useMemo(() => (file ? filterPackages(file.packages, query) : []), [file, query])
  const edition = file?.edition ?? (RELEASE_BUILD ? 'release' : 'personal')

  return (
    <div className="@container flex flex-col gap-6" lang={LOCALES[language]} data-about>
      <div className="grid gap-6 @6xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <SettingsSection title={copy.versionPanel}>
            <SettingsRow
              title={copy.version}
              control={
                <span className="wrap-anywhere font-mono text-sm" data-about-version>
                  {file?.version ?? '…'}
                </span>
              }
            />
            <SettingsRow
              title={copy.editionLabel}
              control={
                <span className="text-sm" data-about-edition={edition}>
                  {copy.edition[edition]}
                </span>
              }
            />
          </SettingsSection>
          <SettingsSection title={copy.privacyPanel}>
            <div className="space-y-2 px-4 py-4 text-sm leading-relaxed" data-about-privacy>
              <p className="break-keep wrap-break-word">{copy.privacy}</p>
              <ul className="list-disc space-y-1.5 ps-5 text-muted-foreground text-xs leading-normal">
                {copy.network.map((line) => (
                  <li key={line} className="break-keep wrap-break-word">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </SettingsSection>
          <SettingsSection title={copy.noticePanel}>
            <NoticePoints className="px-4 py-4 ps-9" />
          </SettingsSection>
        </div>
        <SettingsSection title={copy.licensePanel} className="min-w-0 self-start">
          <div className="space-y-3 px-4 py-4">
            <p className="break-keep wrap-break-word text-muted-foreground text-xs leading-normal">{copy.license}</p>
            <div
              className="space-y-3 rounded-lg bg-muted/50 p-3 font-mono text-[11px] text-foreground leading-relaxed"
              lang="en"
              data-about-license
            >
              {LICENSE_PARAGRAPHS.map((paragraph) => (
                <p key={paragraph} className="wrap-break-word">
                  {paragraph}
                </p>
              ))}
            </div>
          </div>
        </SettingsSection>
      </div>

      <SettingsSection title={copy.thirdPartyPanel} data-about-third-party>
        <div className="space-y-3 px-4 py-4">
          <p className="text-muted-foreground text-xs">{copy.noticedIntro}</p>
          <div className="grid gap-3 @3xl:grid-cols-2 @6xl:grid-cols-3">
            {copy.noticed.map((entry) => (
              <div key={entry.id} className="space-y-1.5 rounded-lg border p-3" data-about-noticed={entry.id}>
                <h3 className="font-medium text-sm">{entry.name}</h3>
                <p className="break-keep wrap-break-word text-muted-foreground text-xs leading-normal">{entry.terms}</p>
                <p className="flex flex-wrap gap-x-3 gap-y-1">
                  {entry.links.map((link) => (
                    <OutLink key={link.url} {...link} />
                  ))}
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-3 px-4 py-4">
          {error ? (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-destructive-foreground">
                {copy.loadFailed}
                {tx.colon}
                {error}
              </span>
              <Button variant="outline" size="sm" onClick={retry}>
                {copy.retry}
              </Button>
            </div>
          ) : !file ? (
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <Spinner aria-hidden="true" className="size-3.5" />
              {copy.loading}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs" data-about-package-count={file.packages.length}>
                  {copy.packagesIntro(file.packages.length, file.source)}
                </p>
                <Input
                  type="search"
                  size="sm"
                  className="w-full sm:w-64"
                  placeholder={copy.filter}
                  aria-label={copy.filter}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {hasElectron(file) ? <p className="text-muted-foreground text-xs">{copy.electronNote}</p> : null}
              {packages.length ? (
                <ul className="grid gap-x-6 @xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-4" data-about-packages>
                  {packages.map((entry) => (
                    <li
                      key={`${entry.name}@${entry.version}`}
                      className="flex min-w-0 items-baseline gap-2 border-b py-1.5 text-xs"
                      data-about-package={entry.name}
                    >
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 truncate font-medium text-foreground underline-offset-2 hover:underline"
                        title={entry.name}
                      >
                        {entry.name}
                      </a>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{entry.version}</span>
                      <span
                        className="ms-auto max-w-[45%] shrink-0 truncate text-muted-foreground"
                        title={entry.license ?? copy.unknownLicense}
                      >
                        {entry.license ?? copy.unknownLicense}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-xs">{copy.nothingMatches}</p>
              )}
            </>
          )}
        </div>
      </SettingsSection>
    </div>
  )
}
