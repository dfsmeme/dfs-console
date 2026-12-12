export function returnGate() {
  let away = false
  return {
    left: () => {
      away = true
    },
    back: () => {
      const was = away
      away = false
      return was
    },
  }
}

export function stampGate() {
  let loaded = -1
  let wanted = -1
  return {
    loaded: (stamp: number) => {
      loaded = Math.max(loaded, stamp)
    },
    wants: (stamp: number) => {
      wanted = Math.max(wanted, stamp)
      return stamp > loaded
    },
    stillWanted: () => wanted > loaded,
  }
}
