let base = document.title
let prefix = ''

function apply() {
  const next = prefix + base
  if (document.title !== next) document.title = next
}

export function setBaseTitle(title: string) {
  base = title
  apply()
}

export function setTitlePrefix(next: string) {
  prefix = next
  apply()
}
