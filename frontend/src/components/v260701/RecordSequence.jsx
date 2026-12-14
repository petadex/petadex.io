// frontend/src/components/v260701/RecordSequence.jsx
//
// The "Sequence" card of a v260701 sequence record: SequenceViewer in blocks of ten, the catalytic core shaded and
// the catalytic residues marked, both worked out from the record (GET /api/sequence/:id). Drop it in with
// <RecordSequence rec={rec} />; pass `highlightRange` ({ start, end, label }, 1-based) to select a span from outside,
// e.g. a domain or residue picked in the feature tracks.
//
// Also exports coreDomains / useCoreDomains, the record's catalytic core in the domain shape CatalyticDomainsPanel
// takes, so the feature tracks and this card read the same positions.
import React, { useMemo } from "react"
import SequenceViewer from "../sequence/SequenceViewer"
import { parseSiteIdentities } from "./common"

/** The domain name of the record's clusters (90 % first, then 30 %), or null. */
export const recordDomainName = rec =>
  rec?.cluster_rows?.["90"]?.domain_name || rec?.cluster_rows?.["30"]?.domain_name || null

/**
 * The record's core as the domain shape CatalyticDomainsPanel takes. `catalytic_positions` are the catalytic residues
 * at their positions in THIS sequence ("S160" -> { char: "S", pos: 160 }), kept only where the sequence carries that
 * residue there.
 */
export function coreDomains(rec, domainName) {
  const c = rec?.core
  if (!c) return []
  const { residues, states } = parseSiteIdentities(c.catalytic)
  const important = parseSiteIdentities(c.important)
  const positions = residues
    .map(r => /^([A-Z])(\d+)$/.exec(r))
    .filter(Boolean)
    .map(([, char, pos]) => ({ char, pos: Number(pos) }))
    .filter(r => !rec.seq || rec.seq[r.pos - 1] === r.char)
  return [{
    pazy_hmm_id: c.hmm,
    hmm_source: "PETadex v260701 component HMM",
    domain: domainName ? `${domainName} (${c.component})` : `Catalytic core (${c.component})`,
    domain_start: c.start,
    domain_end: c.end,
    catalytic_residues: residues,
    catalytic_match_states: states,
    catalytic_positions: positions,
    evidence_type: `HMM ${c.hmm} hit, e-value ${c.evalue != null ? Number(c.evalue).toExponential(1) : "—"}` +
      (important.residues.length ? `; other conserved sites ${important.residues.join(", ")}` : ""),
  }]
}

/** coreDomains for a record, memoised on the record. */
export function useCoreDomains(rec) {
  const domainName = recordDomainName(rec)
  return useMemo(() => coreDomains(rec, domainName), [rec, domainName])
}

export default function RecordSequence({ rec, highlightRange = null, title = "Sequence", className = "card p-5" }) {
  const domains = useCoreDomains(rec)
  const marks = useMemo(
    () => (domains[0]?.catalytic_positions || []).map(r => ({ pos: r.pos, char: r.char, label: "catalytic residue" })),
    [domains]
  )
  const region = useMemo(
    () => (rec.core ? { start: rec.core.start, end: rec.core.end, label: "Catalytic core" } : null),
    [rec.core]
  )
  return (
    <section className={className}>
      {title && <h2 className="text-xl font-semibold text-foreground m-0">{title}</h2>}
      <SequenceViewer
        aminoAcidSequence={rec.seq}
        header={[rec.id, rec.accession].filter(Boolean).join(" ")}
        nucleotideSequence={null}
        highlightRange={highlightRange}
        marks={marks}
        region={region}
        layout="blocks"
        defaultColored={false}
        className="!px-0 !pb-0 !pt-2"
      />
    </section>
  )
}
