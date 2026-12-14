// frontend/src/components/corpus/CatalyticDomainsPanel.jsx
//
// Catalytic-domain evidence for a corpus ORF, from the corpus-keyed route
// GET /api/orf/{orfId}/domains (petadex_catalytic_domains + pazy_hmms). This is a
// FACTUAL, deterministic HMM match — framed as EVIDENCE with coordinates, never
// as a function claim ("is a PETase"). See the framing discipline in "01 -
// Per-Sequence Annotation Plan" and "03 - Frontend Wiring".
//
// NOTE: this intentionally does NOT use the curated LazyPetadexCatalyticDomainsPanel
// / /api/petadex-domains route — that route resolves the integer id against the
// enzyme_fastaa namespace (a different protein for the same integer) and serves a
// mismatched sequence. This panel is keyed purely on the corpus orf_id.
import React, { useEffect, useState } from "react"
import config from "../../config"

// Deterministic per-domain hue (same golden-angle scheme used for family colors
// elsewhere) so a domain's track block and its legend swatch always match.
// Starts at blue so a domain block never reads as the catalytic-residue red drawn on it.
const domainHue = i => (210 + i * 137.508) % 360

// Small caret marking a domain boundary (start or end) on the SEQUENCE axis,
// with its residue-position label. `leftPct` is the boundary position along the
// 1..length axis; these ARE sequence coordinates (unlike catalytic match states).
function BoundaryTick({ leftPct, pos, hue, dim }) {
  return (
    <div
      className={`absolute top-0 flex flex-col items-center ${
        dim ? "opacity-40" : ""
      }`}
      style={{ left: `${leftPct}%`, transform: "translateX(-50%)" }}
    >
      {/* caret points UP at the domain block above */}
      <svg width="9" height="6" viewBox="0 0 9 6" aria-hidden="true">
        <path d="M4.5 0 L9 6 L0 6 Z" fill={`hsl(${hue} 65% 45%)`} />
      </svg>
      <span className="text-[0.8125rem] leading-none font-mono text-muted-foreground mt-1">
        {pos}
      </span>
    </div>
  )
}

/**
 * The specifically-hit catalytic residues annotated on the PAZy HMM MODEL axis
 * (match-state coordinates). These are deliberately NOT placed on the 1..length
 * sequence axis: `catalytic_match_states` are HMM-relative positions, so putting
 * them on the sequence line would be a fabricated coordinate (see the framing
 * discipline in "01"/"04"). Each hit residue is a small down-arrow at its match
 * state, labelled with the residue letter (above) and the state number (below).
 * Residue letters (`catalytic_residues`) are paired with states by index (both
 * are ordered N→C); a missing letter falls back to "•".
 */
function HmmStateMap({ residues, states }) {
  const pairs = states
    .map((s, i) => ({ residue: residues[i] || "•", state: Number(s) }))
    .filter(p => Number.isFinite(p.state))
  if (!pairs.length) return null

  const maxState = Math.max(...pairs.map(p => p.state))
  const denom = Math.max(maxState - 1, 1)
  const pct = s => ((s - 1) / denom) * 100

  return (
    <div className="mt-3 pt-3 border-t border-border/60">
      <p className="text-sm text-muted-foreground m-0 mb-3">
        Hit catalytic residues · PAZy HMM match-state coordinates{" "}
        <span className="font-normal text-muted-foreground/80">
          (model positions, not sequence residues)
        </span>
      </p>
      <div className="relative h-11">
        {/* HMM model axis line */}
        <div className="absolute left-0 right-0 bottom-4 h-px bg-border" />
        {pairs.map((p, i) => (
          <div
            key={`${p.residue}-${p.state}-${i}`}
            className="absolute top-0 flex flex-col items-center"
            style={{ left: `${pct(p.state)}%`, transform: "translateX(-50%)" }}
            title={`Catalytic ${p.residue} at HMM match state ${p.state}`}
          >
            <span className="text-sm font-mono font-semibold text-foreground leading-none">
              {p.residue}
            </span>
            {/* arrow points DOWN at the model axis */}
            <svg
              width="9"
              height="6"
              viewBox="0 0 9 6"
              className="my-0.5"
              aria-hidden="true"
            >
              <path d="M4.5 6 L9 0 L0 0 Z" fill="hsl(150 60% 38%)" />
            </svg>
            <span className="text-[0.8125rem] font-mono text-muted-foreground leading-none">
              {p.state}
            </span>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[0.8125rem] font-mono text-muted-foreground">
        <span>match state 1</span>
        <span>{maxState}</span>
      </div>
    </div>
  )
}

/**
 * Standalone linear representation of the sequence (a 1..length axis) with the
 * factual catalytic domains drawn on it to scale. This is NOT overlaid on the
 * residue-by-residue SequenceViewer — it's its own schematic line. The domain
 * spans (`domain_start`–`domain_end`) ARE sequence coordinates, so each domain
 * is a block positioned proportionally along the axis, with small boundary carets
 * marking the start/end residue positions. No fabricated residue positions: the
 * catalytic residues are HMM-relative, so they are annotated separately on a
 * per-domain HMM match-state axis (see HmmStateMap), never as ticks on this line.
 *
 * Each domain block is selectable; selecting one highlights the matching region
 * in the SequenceViewer above (via the panel's `onSelectDomain` callback).
 *
 * @param {{
 *   domains: any[],
 *   seqLength: number | null,
 *   selectedIdx: number | null,
 *   onToggle: (i: number) => void,
 * }} props
 */
function DomainTrack({ domains, seqLength, selectedIdx, onToggle, onSelectResidue, showLegend = true }) {
  const len = Number(seqLength)
  if (!Number.isFinite(len) || len <= 0 || !domains?.length) return null

  const hasSelection = selectedIdx != null

  return (
    <div className="mb-5">
      <div className="flex justify-between text-[0.8125rem] text-muted-foreground font-mono mb-1">
        <span>1</span>
        <span>{len} aa</span>
      </div>

      {/* Catalytic residues that sit at known positions in THIS sequence (catalytic_positions), pinned above the
          line. Selecting one highlights it in the sequence viewer. */}
      {domains.some(d => d.catalytic_positions?.length) && (
        <div className="relative h-16 mb-1">
          {(() => {
            // Two label rows: a pin too close to the previous one on the lower row is lifted to the upper row.
            let lastLow = -Infinity
            return domains
              .flatMap(d => d.catalytic_positions || [])
              .sort((a, b) => a.pos - b.pos)
              .map(r => {
                const pct = ((r.pos - 0.5) / len) * 100
                const up = pct - lastLow < 12
                if (!up) lastLow = pct
                return { ...r, pct, up }
              })
          })().map(r => {
            const pct = r.pct
            return (
              <button
                type="button"
                key={`pin-${r.pos}`}
                onClick={() => onSelectResidue?.(r.pos)}
                title={`${r.char}${r.pos}: show in the sequence`}
                className="absolute bottom-0 flex flex-col items-center bg-transparent border-0 p-0 cursor-pointer"
                style={{ left: `${pct}%`, transform: "translateX(-50%)" }}
              >
                <span
                  className="rounded-xs px-1.5 py-px font-mono text-sm font-bold text-white leading-snug"
                  style={{ background: "var(--catalytic, var(--accent))" }}
                >
                  {r.char}{r.pos}
                </span>
                <span className={`block w-0.5 ${r.up ? "h-10" : "h-3"}`} style={{ background: "var(--catalytic, var(--accent))" }} />
              </button>
            )
          })}
        </div>
      )}

      {/* Schematic line: the whole sequence as the base bar, domains as scaled
          selectable blocks positioned along it. */}
      <div
        className="relative h-7 w-full rounded bg-surface-sunken border border-border overflow-hidden"
        role="group"
        aria-label={`Catalytic domain map across ${len} residues`}
      >
        {domains.map((d, i) => {
          const start = Math.max(1, Number(d.domain_start) || 1)
          const end = Math.min(len, Number(d.domain_end) || len)
          if (!(end >= start)) return null
          const left = ((start - 1) / len) * 100
          const width = Math.max(((end - start + 1) / len) * 100, 0.5)
          const active = selectedIdx === i
          return (
            <button
              type="button"
              key={`${d.pazy_hmm_id}-${i}`}
              onClick={() => onToggle(i)}
              aria-pressed={active}
              title={`${d.domain || d.pazy_hmm_id} · residues ${start}–${end}${
                active ? " (selected)" : " — click to highlight in sequence"
              }`}
              className={[
                "absolute top-0 h-full flex items-center justify-center overflow-hidden",
                "cursor-pointer transition-all focus:outline-none",
                active
                  ? "ring-2 ring-inset ring-foreground z-10"
                  : hasSelection
                  ? "opacity-40 hover:opacity-70"
                  : "hover:brightness-110",
              ].join(" ")}
              style={{
                left: `${left}%`,
                width: `${width}%`,
                backgroundColor: `hsl(${domainHue(i)} 65% 52% / 0.9)`,
              }}
            >
              <span className="text-sm font-medium text-white px-1 truncate">
                {d.domain || d.pazy_hmm_id}
              </span>
            </button>
          )
        })}
      </div>

      {/* Domain boundary carets: small arrows at each domain's start/end with the
          residue-position label (sequence coordinates). */}
      <div className="relative h-4 mt-1">
        {domains.map((d, i) => {
          const start = Math.max(1, Number(d.domain_start) || 1)
          const end = Math.min(len, Number(d.domain_end) || len)
          if (!(end >= start)) return null
          const active = selectedIdx === i
          const dim = hasSelection && !active
          return (
            <React.Fragment key={`bound-${d.pazy_hmm_id}-${i}`}>
              <BoundaryTick
                leftPct={((start - 1) / len) * 100}
                pos={start}
                hue={domainHue(i)}
                dim={dim}
              />
              <BoundaryTick
                leftPct={(end / len) * 100}
                pos={end}
                hue={domainHue(i)}
                dim={dim}
              />
            </React.Fragment>
          )
        })}
      </div>

      {/* Legend: domain name + exact residue range, color-matched to the track.
          Also selectable, mirroring the blocks. */}
      {showLegend && <div className="flex flex-wrap gap-x-2 gap-y-1 mt-2">
        {domains.map((d, i) => {
          const active = selectedIdx === i
          return (
            <button
              type="button"
              key={`legend-${d.pazy_hmm_id}-${i}`}
              onClick={() => onToggle(i)}
              aria-pressed={active}
              className={[
                "inline-flex items-center gap-1.5 text-sm rounded px-1.5 py-0.5 transition-colors",
                "focus:outline-none focus:ring-1 focus:ring-foreground/40",
                active
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-surface-raised",
              ].join(" ")}
            >
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: `hsl(${domainHue(i)} 65% 52%)` }}
              />
              <span className={active ? "text-foreground" : "text-foreground/90"}>
                {d.domain || d.pazy_hmm_id}
              </span>
              <span className="font-mono">
                ({d.domain_start}–{d.domain_end})
              </span>
            </button>
          )
        })}
      </div>}

      {hasSelection && (
        <p className="text-sm text-muted-foreground mt-1.5 m-0">
          Highlighting residues {domains[selectedIdx]?.domain_start}–
          {domains[selectedIdx]?.domain_end} in the sequence. Click again to
          clear.
        </p>
      )}
    </div>
  )
}

/**
 * Feature tracks (InterPro / Nightingale style): one labelled row per feature over the same 1..length axis —
 * a ruler, the HMM domain(s), and the catalytic residues at their positions in THIS sequence. Selecting a domain or a
 * residue highlights it in the sequence viewer (via the panel's callbacks).
 */
function FeatureTracks({ domains, seqLength, selectedIdx, onToggle, onSelectResidue, domainColor, domainInk }) {
  const len = Number(seqLength)
  if (!Number.isFinite(len) || len <= 0) return null
  const pct = p => ((p - 0.5) / len) * 100
  let step = 5000
  for (const s of [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]) if (len / s <= 10) { step = s; break }
  const ticks = [1]
  for (let t = step; t < len; t += step) if ((len - t) / len > 0.04) ticks.push(t)
  ticks.push(len)
  const residues = domains.flatMap(d => d.catalytic_positions || []).sort((a, b) => a.pos - b.pos)
  const label = "text-[0.9375rem] text-muted-foreground"
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-4 gap-y-4 items-center">
      <span className={label}>Position</span>
      <div className="relative h-7 border-b border-border-strong" aria-hidden="true">
        {ticks.map((t, i) => (
          <span key={t} className="absolute bottom-0 flex flex-col items-center"
            style={{ left: `${pct(t)}%`, transform: i === 0 ? "none" : i === ticks.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}>
            <span className="text-[0.8125rem] font-mono tabular-nums text-muted-foreground leading-none">{t}</span>
            <span className="block w-px h-2 mt-1 bg-border-strong" />
          </span>
        ))}
      </div>

      <span className={label}>HMM domain</span>
      <div className="relative h-7">
        {domains.map((d, i) => {
          const start = Math.max(1, Number(d.domain_start) || 1)
          const end = Math.min(len, Number(d.domain_end) || len)
          if (!(end >= start)) return null
          const active = selectedIdx === i
          return (
            <button type="button" key={`${d.pazy_hmm_id}-${i}`} onClick={() => onToggle(i)} aria-pressed={active}
              title={`${d.domain || d.pazy_hmm_id}, residues ${start}–${end}: ${active ? "selected" : "highlight in the sequence"}`}
              className={`absolute top-0 h-full rounded-sm border-0 cursor-pointer overflow-hidden flex items-center justify-center text-sm font-medium ${domainInk ? "" : "text-white"} ${active ? "ring-2 ring-foreground" : "hover:brightness-110"}`}
              style={{ left: `${pct(start)}%`, width: `${pct(end + 0.5) - pct(start - 0.5)}%`, backgroundColor: domainColor || `hsl(${domainHue(i)} 60% 48%)`, color: domainInk }}>
              <span className="truncate px-2">{d.domain || d.pazy_hmm_id}, {start}–{end}</span>
            </button>
          )
        })}
      </div>

      <span className={label}>Catalytic residues</span>
      <div className="relative h-7">
        <div className="absolute left-0 right-0 top-1/2 h-px bg-border" />
        {residues.length === 0 && <span className="relative text-sm text-muted-foreground bg-card pr-2">None recorded at a sequence position</span>}
        {residues.map(r => (
          <button type="button" key={r.pos} onClick={() => onSelectResidue?.(r.pos)} title={`${r.char}${r.pos}: show in the sequence`}
            className="absolute top-0 h-full rounded-xs border-0 px-1.5 font-mono text-sm font-bold text-white cursor-pointer"
            style={{ left: `${pct(r.pos)}%`, transform: "translateX(-50%)", background: "var(--catalytic, var(--accent))" }}>
            {r.char}{r.pos}
          </button>
        ))}
      </div>
    </div>
  )
}

function Domain({ d, onSelectResidue, compact = false }) {
  const residues = Array.isArray(d.catalytic_residues)
    ? d.catalytic_residues.filter(Boolean)
    : []
  const states = Array.isArray(d.catalytic_match_states)
    ? d.catalytic_match_states.filter(Boolean)
    : []

  return (
    <div className={`rounded-lg border border-border bg-surface-raised ${compact ? "p-3" : "p-4"}`}>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h3 className="text-base font-semibold text-foreground m-0">
          {d.domain || "PAZy HMM domain"}
        </h3>
        <span className="font-mono text-sm text-muted-foreground">
          residues {d.domain_start}–{d.domain_end}
        </span>
      </div>

      <p className="text-base text-secondary-foreground mt-2 mb-0 leading-relaxed">
        Matched {d.hmm_source || "PAZy HMM"}{" "}
        <span className="font-mono text-foreground">{d.pazy_hmm_id}</span> over
        residues {d.domain_start}–{d.domain_end}.
        {residues.length > 0 && (
          <>
            {" "}
            Catalytic residues{" "}
            {d.catalytic_positions?.length ? (
              d.catalytic_positions.map((r, i) => (
                <React.Fragment key={r.pos}>
                  {i > 0 && " "}
                  <button
                    type="button"
                    onClick={() => onSelectResidue?.(r.pos)}
                    title="Show in the sequence"
                    className="rounded-xs px-1.5 font-mono font-bold text-white border-0 cursor-pointer"
                    style={{ background: "var(--catalytic, var(--accent))" }}
                  >
                    {r.char}{r.pos}
                  </button>
                </React.Fragment>
              ))
            ) : (
              <span className="font-mono text-foreground">
                {residues.join(", ")}
              </span>
            )}{" "}
            present
            {states.length > 0 && (
              <>
                {" "}
                (HMM match states{" "}
                <span className="font-mono">{states.join(", ")}</span>)
              </>
            )}
            .
          </>
        )}
      </p>

      {states.length > 0 && !compact && <HmmStateMap residues={residues} states={states} />}

      {d.evidence_type && (
        <p className="text-sm text-muted-foreground mt-2 mb-0">
          Evidence: {d.evidence_type}
          {d.date_performed
            ? ` · ${String(d.date_performed).slice(0, 10)}`
            : ""}
        </p>
      )}
    </div>
  )
}

/**
 * @param {{
 *   orfId: number | string | null,
 *   seqLength?: number | null,
 *   onSelectDomain?: (range: { start: number, end: number, label: string } | null) => void,
 * }} props
 */
export default function CatalyticDomainsPanel({
  orfId,
  seqLength,
  onSelectDomain,
  // (pos) => void: a catalytic residue was chosen (domains carrying catalytic_positions only).
  onSelectResidue,
  // compact: tighter padding and no separate HMM match-state map (the states stay in the text), for one-screen pages.
  compact = false,
  // show: "all" (track, then the domain details: the long-standing panel), "tracks" (feature tracks only),
  // or "evidence" (the domain details only).
  show = "all",
  // domainColor / domainInk: one CSS colour for every domain block in the feature tracks, and its text colour (e.g.
  // the record page's var(--core-strong) / var(--core-ink), so the track matches the core in the sequence). Default:
  // a hue per domain, white text.
  domainColor,
  domainInk,
  className = "",
  domains: preloaded = null,
  title = "Catalytic domains",
  note = "Deterministic PAZy HMM matches with coordinates — shown as evidence, not a function assignment.",
}) {
  const [domains, setDomains] = useState([])
  const [status, setStatus] = useState("idle") // idle | loading | ready | empty | error
  const [selectedIdx, setSelectedIdx] = useState(null)

  // Reset any selection when the ORF changes (and clear the parent highlight).
  useEffect(() => {
    setSelectedIdx(null)
    onSelectDomain?.(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orfId])

  const toggleDomain = i => {
    const next = selectedIdx === i ? null : i
    setSelectedIdx(next)
    if (next == null) {
      onSelectDomain?.(null)
      return
    }
    const d = domains[next]
    onSelectDomain?.({
      start: Number(d.domain_start),
      end: Number(d.domain_end),
      label: d.domain || d.pazy_hmm_id,
    })
  }

  useEffect(() => {
    // Preloaded domains (v260701 pages carry the core in the sequence record): no fetch.
    if (Array.isArray(preloaded)) {
      setDomains(preloaded)
      setStatus(preloaded.length ? "ready" : "empty")
      return
    }
    if (orfId == null || orfId === "") {
      setStatus("idle")
      return
    }

    let cancelled = false
    setStatus("loading")

    fetch(`${config.apiUrl}/orf/${encodeURIComponent(String(orfId))}/domains`)
      .then(async res => {
        if (cancelled) return
        if (!res.ok) {
          setStatus("error")
          return
        }
        const data = await res.json()
        if (cancelled) return
        const list = Array.isArray(data) ? data : []
        setDomains(list)
        setStatus(list.length ? "ready" : "empty")
      })
      .catch(() => {
        if (!cancelled) setStatus("error")
      })

    return () => {
      cancelled = true
    }
  }, [orfId, preloaded])

  // Render nothing while loading/idle (avoids layout flash on the common
  // no-domains case).
  if (status === "idle" || status === "loading") return null

  return (
    <section className={`card ${compact ? "p-5" : "p-6"} ${className}`}>
      <div className="flex items-center gap-2 mb-1">
        <h2 className="text-xl font-semibold text-foreground m-0">
          {title}
        </h2>
        <span className="inline-flex items-center rounded-full bg-success/15 px-2.5 py-0.5 text-sm font-medium text-success">
          HMM evidence
        </span>
      </div>
      <p className="text-[0.9375rem] text-muted-foreground mt-1 mb-4">
        {note}
      </p>

      {status === "ready" && show === "tracks" && (
        <FeatureTracks domains={domains} seqLength={seqLength} selectedIdx={selectedIdx}
          onToggle={toggleDomain} onSelectResidue={onSelectResidue} domainColor={domainColor} domainInk={domainInk} />
      )}
      {status === "ready" && show === "evidence" && (
        <div className="space-y-3">
          {domains.map((d, i) => <Domain key={`${d.pazy_hmm_id}-${i}`} d={d} onSelectResidue={onSelectResidue} />)}
        </div>
      )}
      {status === "ready" && show === "all" && (
        // compact: the track and the domain details side by side, to keep the panel short.
        <div className={compact ? "grid grid-cols-1 xl:grid-cols-2 gap-x-6 items-start" : ""}>
          <DomainTrack
            domains={domains}
            seqLength={seqLength}
            selectedIdx={selectedIdx}
            onToggle={toggleDomain}
            onSelectResidue={onSelectResidue}
            showLegend={!(compact && domains.length === 1)}
          />
          <div className="space-y-3">
            {domains.map((d, i) => (
              <Domain key={`${d.pazy_hmm_id}-${i}`} d={d} onSelectResidue={onSelectResidue} compact={compact} />
            ))}
          </div>
        </div>
      )}

      {status === "empty" && (
        <p className="text-sm text-muted-foreground m-0">
          No PAZy catalytic-HMM match is recorded for this ORF.
        </p>
      )}

      {status === "error" && (
        <p className="text-sm text-muted-foreground m-0">
          Catalytic-domain evidence could not be loaded.
        </p>
      )}
    </section>
  )
}
