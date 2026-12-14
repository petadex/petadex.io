// frontend/src/components/common/Pager.jsx
//
// Client-side paging for short lists (/explore, sequence pages): usePage() slices the items, <Pager> shows "1–5 of 15 ‹ ›".
// Renders nothing when everything fits on one page.
import React, { useState } from "react"
import { fmtInt } from "../v260701/common"

export function usePage(items, size) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / size))
  const p = Math.min(page, pages - 1)
  return { rows: items.slice(p * size, p * size + size), page: p, pages, total: items.length, size, setPage }
}

export default function Pager({ page, pages, total, size, setPage, label = "items" }) {
  if (pages <= 1) return null
  const from = page * size + 1
  const to = Math.min(total, from + size - 1)
  const btn = "w-9 h-9 rounded-md border border-border-strong bg-transparent text-lg leading-none text-foreground cursor-pointer hover:bg-surface-raised disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent"
  return (
    <nav aria-label={`Pages of ${label}`} className="flex items-center justify-end gap-2 mt-4 text-[0.9375rem] text-muted-foreground tabular-nums">
      <span aria-live="polite">{fmtInt(from)}–{fmtInt(to)} of {fmtInt(total)}</span>
      <button type="button" className={btn} onClick={() => setPage(page - 1)} disabled={page === 0} aria-label="Previous page">‹</button>
      <button type="button" className={btn} onClick={() => setPage(page + 1)} disabled={page >= pages - 1} aria-label="Next page">›</button>
    </nav>
  )
}
