const WORD_CLASS_NAME = '[overflow-wrap:anywhere]'

function withVisibleControlCharacters(text: string) {
  let visible = ''
  for (const char of text) {
    const code = char.charCodeAt(0)
    const hidden = (code < 32 && char !== '\t' && char !== '\n') || code === 127
    visible += hidden ? `\\x${code.toString(16).padStart(2, '0')}` : char
  }
  return visible
}

function PlainWords({ code }: { code: string }) {
  let offset = 0
  return code.split(/(\s+)/u).map((part, index) => {
    const key = `${offset}`
    offset += part.length
    return index % 2 === 1 || part === '' ? (
      part
    ) : (
      <span key={key} className={WORD_CLASS_NAME}>
        {part}
      </span>
    )
  })
}

export function ShellCommandBlock({ command }: { command: string }) {
  const code = withVisibleControlCharacters(command.trim())
  if (!code) return null
  return (
    <div className="whitespace-pre-wrap font-mono text-foreground/85">
      <PlainWords code={code} />
    </div>
  )
}
