import { useEffect, useState } from 'react'
import type { ThirdPartyFile, ThirdPartyPackage } from '../../../shared/api'

export const THIRD_PARTY_URL = '/third-party.json'

export { ABOUT_COPY, type AboutCopy, type NoticedComponent } from '../copy/lib/about'

export function licenseParagraphs(text: string) {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
}

export function filterPackages(packages: ThirdPartyPackage[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return packages
  return packages.filter((entry) => {
    const text = `${entry.name} ${entry.version} ${entry.license ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export function hasElectron(file: ThirdPartyFile) {
  return file.packages.some((entry) => entry.name === 'electron')
}

export function useThirdParty() {
  const [file, setFile] = useState<ThirdPartyFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    void attempt
    setError(null)
    fetch(THIRD_PARTY_URL, { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return (await res.json()) as ThirdPartyFile
      })
      .then((next) => {
        if (!cancelled) setFile(next)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  return { file, error, retry: () => setAttempt((n) => n + 1) }
}
