import * as React from "react"

const MOBILE_BREAKPOINT = 768
const query = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(query)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

export function useIsMobile() {
  return React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

// DEC-279: tablets (768–1023 px) get their own dashboard composition.
const tabletQuery = `(min-width: ${MOBILE_BREAKPOINT}px) and (max-width: 1023px)`
function subscribeTablet(onChange: () => void) {
  const mql = window.matchMedia(tabletQuery)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

export function useIsTablet() {
  return React.useSyncExternalStore(
    subscribeTablet,
    () => window.matchMedia(tabletQuery).matches,
    () => false,
  )
}
