// frontend/src/components/explore/PathStrip.jsx
//
// A protein's path through the hierarchy, protein -> enzyme (90 %) -> family (60 %) -> superfamily (30 %) -> domain,
// as five linked cards. Used by the /explore lookup and the Overview tab of the sequence pages.
import React from "react"
import { Link } from "gatsby"
import { fmtInt, sequenceHref, clusterHref } from "../v260701/common"
import { RUNGS, Glyph } from "./HierarchyLadder"

/** The protein's path, one entry per rung, for the strip here and the marks on the ladder. */
export function pathOf(rec, domains) {
  if (!rec) return null
  const rows = rec.cluster_rows || {}
  const dom = domains.find(d => d.fold === rec.core?.cath_fold)
  return {
    protein: { id: rec.id, href: sequenceHref(rec.id), note: `${fmtInt(rec.length)} residues` },
    90: cell(90, rec.clusters?.c90, rows["90"], rec.id),
    60: cell(60, rec.clusters?.c60, rows["60"], rec.id),
    30: cell(30, rec.clusters?.c30, rows["30"], rec.id),
    domain: { id: dom?.name || rec.core?.cath_fold || "–", note: dom?.cath_code ? `CATH ${dom.cath_code}` : null },
  }
}

function cell(level, id, row, proteinId) {
  if (!id) return { id: "–" }
  const size = row?.member_count != null ? `${fmtInt(row.member_count)} protein${row.member_count === 1 ? "" : "s"}` : null
  return { id, href: clusterHref(level, id), note: [size, id === proteinId ? "this protein is the centroid" : null].filter(Boolean).join(" · ") }
}

/**
 * The same path from a GET /api/sequence/:id record alone (no explore summary needed): the fold comes from the
 * record's own cluster rows. `linkSelf: false` leaves the protein card unlinked, for its own page.
 */
export function pathFromRecord(rec, { linkSelf = true } = {}) {
  if (!rec) return null
  const rows = rec.cluster_rows || {}
  const fold = rows["90"]?.domain_name || rows["30"]?.domain_name || rec.core?.cath_fold
  const cath = rows["90"]?.cath_code || rows["30"]?.cath_code
  return {
    protein: { id: rec.id, href: linkSelf ? sequenceHref(rec.id) : null, note: `${fmtInt(rec.length)} residues` },
    90: cell(90, rec.clusters?.c90, rows["90"], rec.id),
    60: cell(60, rec.clusters?.c60, rows["60"], rec.id),
    30: cell(30, rec.clusters?.c30, rows["30"], rec.id),
    domain: { id: fold || "–", note: cath ? `CATH ${cath}` : null },
  }
}

export default function PathStrip({ path, level }) {
  const steps = [RUNGS[0], RUNGS[1], RUNGS[2], RUNGS[3], RUNGS[4]]
  return (
    <ol className="list-none m-0 p-0 grid grid-cols-1 sm:grid-cols-5 gap-2">
      {steps.map((r, i) => {
        const c = path[r.key]
        const hit = level != null ? String(level) === r.key : r.key === "protein"
        return (
          <li key={r.key} className={`card p-3 flex sm:flex-col items-center sm:items-start gap-3 sm:gap-1 ${hit ? "ring-2 ring-info" : ""}`}>
            <span className="flex items-center gap-2">
              <Glyph rung={r} size={28} />
              <span className="text-sm text-muted-foreground">{r.name}{i < 4 && <span aria-hidden="true" className="hidden sm:inline"> →</span>}</span>
            </span>
            <span className="min-w-0">
              {c.href
                ? <Link to={c.href} className="block text-xl font-semibold text-info hover:underline truncate">{c.id}</Link>
                : <span className="block text-xl font-semibold text-foreground truncate" title={c.id}>{c.id}</span>}
              {c.note && <span className="block text-sm text-muted-foreground">{c.note}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

