type Target = () => HTMLElement | null | undefined

export function focusSoon(target: Target, { steal = false } = {}) {
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (!steal && active && active !== document.body) return
    target()?.focus()
  })
}
