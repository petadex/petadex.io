// frontend/src/components/common/Tabs.jsx
//
// One-panel-at-a-time tabs, used by /explore and the sequence pages.
//   - The open tab is kept in the URL hash (#origin), so a link can open a page on a tab, and the hash keeps working
//     after a reload. An unknown hash falls back to the first tab.
//   - ARIA tabs pattern: arrow keys move between tabs, only the active tab is in the tab order.
//   - Inactive panels stay mounted (state such as a selection or a list page survives switching) and are hidden with
//     hidden="until-found", so the browser's find-in-page still reaches them in Chrome/Edge and opens their tab.
//   - A `lazy` panel mounts on first open: for heavy content (3D viewers) or content that fetches when shown.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react"

// useLayoutEffect warns during server rendering; the panels only matter in the browser.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

/** [activeId, choose]: the open tab, synced with the URL hash. `ids` are the tabs that exist right now. */
export function useHashTab(ids) {
  const key = ids.join("|")
  const [tab, setTab] = useState(ids[0])
  useEffect(() => {
    const fromHash = () => {
      const h = decodeURIComponent(window.location.hash.slice(1))
      if (ids.includes(h)) setTab(h)
    }
    fromHash()
    window.addEventListener("hashchange", fromHash)
    return () => window.removeEventListener("hashchange", fromHash)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const choose = id => {
    setTab(id)
    const u = new URL(window.location.href)
    u.hash = id
    window.history.replaceState(null, "", u)
  }
  return [ids.includes(tab) ? tab : ids[0], choose]
}

export function TabBar({ tabs, active, onChoose, label, children }) {
  const onKey = e => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
    if (!d) return
    e.preventDefault()
    const i = tabs.findIndex(t => t.id === active)
    const next = tabs[(i + d + tabs.length) % tabs.length].id
    onChoose(next)
    document.getElementById(`tab-${next}`)?.focus()
  }
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 border-b border-border">
      {/* Scrolls sideways on narrow screens rather than wrapping. */}
      <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto max-w-full" onKeyDown={onKey}>
        {tabs.map(t => (
          <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={active === t.id} aria-controls={`panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1} onClick={() => onChoose(t.id)}
            className={`-mb-px shrink-0 whitespace-nowrap px-1 mr-6 py-3 text-[1.0625rem] font-semibold border-0 border-b-2 bg-transparent cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${active === t.id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {children}
    </div>
  )
}

export function TabPanel({ id, active, onReveal, lazy = false, className = "pt-6", children }) {
  const ref = useRef(null)
  const [opened, setOpened] = useState(active)
  if (active && !opened) setOpened(true)

  // React 18 only knows `hidden` as a boolean, so the until-found value is set on the element directly.
  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (active) el.removeAttribute("hidden")
    else el.setAttribute("hidden", "until-found")
  }, [active])
  useEffect(() => {
    const el = ref.current
    if (!el || !onReveal) return
    const on = () => onReveal(id)
    el.addEventListener("beforematch", on)
    return () => el.removeEventListener("beforematch", on)
  }, [id, onReveal])

  // No padding or margin on the panel itself: an until-found panel still takes up its own box (only its content is
  // skipped), so spacing on it would stack up once per hidden tab. The spacing goes on the inner wrapper.
  return (
    <div ref={ref} id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`}>
      <div className={className}>{lazy && !opened ? null : children}</div>
    </div>
  )
}
