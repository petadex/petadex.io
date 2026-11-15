/* Most common environment category of a sequence or cluster, with the PETadex tie policy (2026-11-15).
 *
 * A category histogram (distinct BioSamples per category) whose top count is shared by several categories has no
 * single most common category: it is shown as "mixed (a / b)", never as one of them. The stored *_dominant field
 * came from an arbitrary pick among tied categories (DuckDB arg_max) before the build fix; new builds store
 * "mixed". The histogram is the source of truth whenever it is available, so ties display correctly for both.
 */

const pretty = slug => String(slug).replace(/_/g, " ")

export function parseHist(hist) {
  if (hist == null) return null
  if (typeof hist === "string") {
    try {
      hist = JSON.parse(hist)
    } catch {
      return null
    }
  }
  return typeof hist === "object" ? hist : null
}

/** Categories sharing the top count, sorted by name ([] when there is no histogram). */
export function topCategories(hist) {
  const h = parseHist(hist)
  if (!h) return []
  const entries = Object.entries(h).filter(([, v]) => Number(v) > 0)
  if (!entries.length) return []
  const max = Math.max(...entries.map(([, v]) => Number(v)))
  return entries.filter(([, v]) => Number(v) === max).map(([k]) => k).sort()
}

export const isTied = hist => topCategories(hist).length > 1

/** Display label: "soil", or "mixed (plant associated / soil)" for a tie. */
export function categoryLabel(hist, dominant) {
  const tops = topCategories(hist)
  if (tops.length > 1) return `mixed (${tops.map(pretty).join(" / ")})`
  if (tops.length === 1) return pretty(tops[0])
  if (dominant == null) return null
  return pretty(dominant)
}

/** Machine-readable value for exports: "soil", or "mixed:plant_associated|soil" for a tie. */
export function categorySlug(hist, dominant) {
  const tops = topCategories(hist)
  if (tops.length > 1) return `mixed:${tops.join("|")}`
  if (tops.length === 1) return tops[0]
  return dominant ?? null
}

/** Label with its share, e.g. "soil (62 %)" or "mixed (plant associated / soil) (40 % each)". */
export function categoryWithShare(hist, dominant, share, fmt, suffix = "") {
  const label = categoryLabel(hist, dominant)
  if (label == null) return null
  if (share == null) return label
  return `${label} (${fmt(share)}${suffix}${isTied(hist) ? " each" : ""})`
}
