// frontend/src/components/corpus/ComputedStatsPanel.jsx
//
// Computed physico-chemical stats for a corpus ORF. These come straight from
// GET /api/orf/:orfId `.computed` ({ mass, pI, gravy }) — derived in-endpoint
// from the amino-acid sequence, NOT measured. Per the framing discipline in
// "03 - Frontend Wiring", the panel is explicitly labelled "computed from
// sequence" so it is never mistaken for an experimental observation.
import React from "react"

/** Format a number with a fixed precision, tolerating null/strings. */
function fmt(value, digits) {
  if (value == null || value === "") return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return n.toFixed(digits)
}

function StatItem({ label, value, unit }) {
  return (
    <div>
      <div className="text-sm mb-1 text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold text-foreground tabular-nums">
        {value}
        {unit ? (
          <span className="text-base font-normal text-muted-foreground">
            {" "}
            {unit}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/**
 * @param {{
 *   computed: { mass?: number|string, pI?: number|string, pi?: number|string, gravy?: number|string } | null,
 *   length: number | null,
 * }} props
 */
// compact: no explanatory line under the title (the badge already says the values are computed).
export default function ComputedStatsPanel({ computed, length, className = "", compact = false }) {
  const c = computed || {}
  // Tolerate both `pI` (doc shape) and `pi` (snake-ish) keys.
  const mass = fmt(c.mass, 2)
  const pI = fmt(c.pI ?? c.pi, 2)
  const gravy = fmt(c.gravy, 3)

  const items = [
    length != null ? { label: "Length", value: length, unit: "aa" } : null,
    mass != null ? { label: "Molecular mass", value: mass, unit: "Da" } : null,
    pI != null ? { label: "Isoelectric point (pI)", value: pI } : null,
    gravy != null ? { label: "GRAVY", value: gravy } : null,
  ].filter(Boolean)

  if (items.length === 0) return null

  return (
    <section className={`card p-6 ${className}`}>
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <h2 className="text-xl font-semibold text-foreground m-0">
          Computed properties
        </h2>
        <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-sm font-medium text-secondary-foreground">
          Computed from sequence
        </span>
      </div>
      {compact ? <div className="mb-4" /> : (
        <p className="text-[0.9375rem] text-muted-foreground mt-1 mb-4">
          Derived from the amino-acid sequence, not measured.
        </p>
      )}

      <div className={`grid gap-3 ${compact ? "grid-cols-2" : "grid-cols-[repeat(auto-fit,minmax(120px,1fr))]"}`}>
        {items.map(item => (
          <StatItem
            key={item.label}
            label={item.label}
            value={item.value}
            unit={item.unit}
          />
        ))}
      </div>
    </section>
  )
}
