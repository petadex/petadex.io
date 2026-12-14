import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  useSlotsPerLine,
  useSequenceRows,
  RulerRow,
  AASpan,
  normalizeRange,
} from "./utils.js"
import { NUCLEOTIDECOLORS, AACOLORS } from "./constants.js"

/** FASTA text: ">header", then the whole sequence on one unbroken line. */
const toFasta = (header, seq) =>
  `>${header.replace(/\s+/g, " ")}\n${seq.replace(/\s+/g, "")}`

/** Copy-to-clipboard button that reads "Copied!" for a moment after a click. */
function CopyButton({ text, label, title }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard API unavailable or denied — silently ignore
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="btn btn-ghost"
      title={title}
    >
      {copied ? "Copied!" : label}
    </button>
  )
}

/**
 * A legend entry that is also a toggle: its swatch shows how the feature is drawn, and pressing it switches that
 * highlighting on or off in the sequence. Off: the swatch is hollow and the label muted.
 */
function LegendToggle({ on, onToggle, swatch, title, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      title={title}
      className={[
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 cursor-pointer transition-colors",
        on
          ? "border-border-strong bg-surface-raised text-foreground"
          : "border-border bg-transparent text-muted-foreground hover:text-foreground",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className="inline-block w-4 h-4 rounded-xs shrink-0"
        style={on ? swatch : { boxShadow: "inset 0 0 0 1.5px var(--border-strong, currentColor)" }}
      />
      {children}
    </button>
  )
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function SequenceViewer({
  nucleotideSequence = null,
  aminoAcidSequence = null,
  // FASTA header (without ">"), shown above the sequence and used by "Copy
  // FASTA". Falls back to "sequence" when the caller has no id.
  header = null,
  className = "",
  // Controlled external highlight (1-based, inclusive). When set (e.g. a domain
  // is selected in the corpus page's domain track), the viewer selects that
  // region and scrolls into view. `null` clears an externally-driven selection.
  highlightRange = null,
  // Residues to mark, by 1-based position: [{ pos, label }] (e.g. the catalytic residues). Always drawn.
  marks = [],
  // A region to shade, 1-based inclusive: { start, end, label } (e.g. the catalytic core). Always drawn.
  region = null,
  // Start with residues coloured by amino acid (the viewer's long-standing default) or plain.
  defaultColored = true,
  // fill: take the parent's height and scroll the residue grid inside it (for pages that fit one screen).
  fill = false,
  // layout: "grid" (ruler over a full-width grid, the long-standing look) or "blocks" (UniProt style: blocks of 10
  // residues with the position of the first residue at the start of each line).
  layout = "grid",
}) {
  const [seqType, setSeqType] = useState("amino-acid")
  const [containerWidth, setWidth] = useState(0)
  const [showRuler, setShowRuler] = useState(true)
  const [colored, setColored] = useState(defaultColored)
  // The region and the marks are each switched on and off by their legend button (both on to start).
  const [showRegion, setShowRegion] = useState(true)
  const [showMarks, setShowMarks] = useState(true)
  const markAt = React.useMemo(
    () => new Map(showMarks ? marks.map(m => [Number(m.pos), m.label || "marked"]) : []),
    [marks, showMarks]
  )
  const inRegion = pos =>
    showRegion && region != null && pos >= region.start && pos <= region.end ? region.label || "region" : false
  const [selStart, setSelStart] = useState(null) // 1-based
  const [selEnd, setSelEnd] = useState(null) // 1-based
  // True only while the selection is driven by an external domain highlight (so
  // we mute the non-domain residues). Cleared the moment the user drags their
  // own selection.
  const [isExternalHighlight, setIsExternalHighlight] = useState(false)
  const isDragging = useRef(false)
  const dragAnchor = useRef(null)
  const containerRef = useRef(null)
  const rootRef = useRef(null)

  const currentSeq =
    seqType === "nucleotide" ? nucleotideSequence : aminoAcidSequence
  const colorScheme = seqType === "nucleotide" ? NUCLEOTIDECOLORS : AACOLORS
  const showToggle = nucleotideSequence !== null && aminoAcidSequence !== null

  // ── Measure container ────────────────────────────────────────────────────────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width
      if (w && w > 0) setWidth(Math.floor(w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const slotsPerLine = useSlotsPerLine(containerWidth)
  const rows = useSequenceRows(currentSeq, slotsPerLine)
  const blocks = layout === "blocks"
  // blocks: 10 cells of 16px + 1px gaps per block, 12px between blocks, a 48px line-number gutter, 12px padding.
  const blocksPerLine = Math.max(1, Math.floor((containerWidth - 24 - 60 + 12) / (10 * 17 + 12)))
  const blockLineStarts = React.useMemo(() => {
    const out = []
    for (let i = 0; i < (currentSeq || "").length; i += blocksPerLine * 10) out.push(i)
    return out
  }, [currentSeq, blocksPerLine])

  // ── Selection range (1-based, inclusive) ────────────────────────────────────
  const [selLo, selHi] =
    selStart != null && selEnd != null
      ? normalizeRange(selStart, selEnd)
      : [null, null]

  const isSelected = useCallback(
    pos => selLo != null && pos >= selLo && pos <= selHi,
    [selLo, selHi]
  )

  // When a domain highlight is active, residues outside it are muted (in
  // brightness/vibrancy) so the highlighted span stands out.
  const highlightActive = isExternalHighlight && selLo != null

  // ── Mouse handlers ───────────────────────────────────────────────────────────
  const handleMouseDown = useCallback(
    pos => e => {
      e.preventDefault()
      isDragging.current = true
      dragAnchor.current = pos
      setIsExternalHighlight(false)
      setSelStart(pos)
      setSelEnd(pos)
    },
    []
  )

  const handleMouseEnter = useCallback(
    pos => () => {
      if (!isDragging.current) return
      setSelEnd(pos)
    },
    []
  )

  const handleMouseUp = useCallback(() => {
    isDragging.current = false
  }, [])

  useEffect(() => {
    window.addEventListener("mouseup", handleMouseUp)
    return () => window.removeEventListener("mouseup", handleMouseUp)
  }, [handleMouseUp])

  // ── Selection info ───────────────────────────────────────────────────────────
  const selectionInfo =
    selLo != null && currentSeq
      ? (() => {
          const slice = currentSeq.slice(selLo - 1, selHi)
          return { slice, lo: selLo, hi: selHi }
        })()
      : null

  const clearSelection = () => {
    setSelStart(null)
    setSelEnd(null)
    setIsExternalHighlight(false)
  }

  const fastaHeader = String(header ?? "").trim() || "sequence"

  // ── External (controlled) highlight ─────────────────────────────────────────
  // Drive the selection from `highlightRange` so a domain selected in the track
  // lights up the matching residues here (reusing the selection machinery gives
  // the range readout + copy for free). Only re-runs when the prop reference
  // changes, so manual drag-selections are never clobbered.
  useEffect(() => {
    const start = Number(highlightRange?.start)
    const end = Number(highlightRange?.end)
    if (
      highlightRange &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 1
    ) {
      // Domain coordinates are amino-acid positions.
      setSeqType("amino-acid")
      setSelStart(start)
      setSelEnd(end)
      setIsExternalHighlight(true)
      // Bring the highlight into view: inside the residue grid when it scrolls on its own, else the page.
      const el = containerRef.current?.querySelector(`[data-pos="${start}"]`)
      if (fill && el) el.scrollIntoView({ behavior: "smooth", block: "nearest" })
      else rootRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    } else if (highlightRange === null) {
      // External deselection clears the externally-driven selection.
      setSelStart(null)
      setSelEnd(null)
      setIsExternalHighlight(false)
    }
  }, [highlightRange])

  // ── Empty state ──────────────────────────────────────────────────────────────
  if (!currentSeq) {
    return (
      <div className={`border border-border rounded-lg ${className}`}>
        <div className="p-8 flex flex-col items-center gap-2 text-center">
          <div className="w-10 h-10 rounded-xl bg-surface-sunken flex items-center justify-center">
            <svg
              className="w-5 h-5 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M9 12h6m-6 0v6m0-6H5m11 0v6m-6 0h6m-6-6V7"
              />
            </svg>
          </div>
          <p className="text-sm text-muted-foreground">
            {seqType === "nucleotide"
              ? "Nucleotide sequence not available"
              : "No sequence available"}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className={`${className} p-6 ${fill ? "flex flex-col min-h-0 h-full" : ""}`} ref={rootRef}>
      {/* ── Header + toggles (one row when filling a fixed-height box) ─────────── */}
      <div className={fill ? "flex flex-wrap items-center gap-x-4 shrink-0" : ""}>
      <div className={`flex items-center gap-2 px-2.5 py-2 ${fill ? "flex-1 min-w-[14rem]" : ""}`}>
        <span
          className="min-w-0 flex-1 truncate font-mono text-sm font-semibold text-foreground"
          title={`>${fastaHeader}`}
        >
          &gt;{fastaHeader}
        </span>
        <CopyButton
          text={toFasta(fastaHeader, currentSeq)}
          label="Copy FASTA"
          title="Copy the header and the whole sequence, as FASTA"
        />
      </div>

      {/* ── Toggle ────────────────────────────────────────────────────────────── */}
      <div className="flex gap-2 items-center justify-between py-2 px-2.5">
        <div className="flex gap-5 flex-wrap text-[0.9375rem]">
          {!blocks && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4"
                onClick={() => setShowRuler(!showRuler)}
                defaultChecked={showRuler}
              />
              Show ruler
            </label>
          )}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4"
              checked={colored}
              onChange={e => setColored(e.target.checked)}
            />
            Colour residues
          </label>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          {showToggle &&
            [
              { value: "amino-acid", label: "Amino Acid" },
              { value: "nucleotide", label: "Nucleotide" },
            ].map(({ value, label }) => (
              <label
                key={value}
                className={[
                  "flex items-center gap-2 px-3 py-1.5 rounded-lg cursor-pointer",
                  "text-sm font-medium transition-colors border",
                  seqType === value
                    ? "bg-accent text-accent-foreground border-accent"
                    : "bg-background text-muted-foreground border-border hover:bg-surface-raised",
                ].join(" ")}
              >
                <input
                  type="radio"
                  value={value}
                  checked={seqType === value}
                  onChange={e => {
                    setSeqType(e.target.value)
                    clearSelection()
                  }}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
        </div>
      </div>

      </div>

      {/* ── Sequence grid ─────────────────────────────────────────────────────── */}
      <div
        ref={containerRef}
        className={`border border-border rounded-lg bg-surface-raised overflow-x-auto ${fill ? "flex-1 min-h-0 overflow-y-auto" : ""}`}
      >
        {containerWidth > 0 && blocks && (
          <div className="p-3 font-mono">
            {blockLineStarts.map(start => (
              <div key={start} className="flex items-center gap-3 py-1">
                <span className="w-12 shrink-0 text-right text-[0.8125rem] text-muted-foreground tabular-nums select-none">
                  {start + 1}
                </span>
                <div className="flex gap-3">
                  {Array.from({ length: Math.ceil(Math.min(blocksPerLine * 10, currentSeq.length - start) / 10) }, (_, b) => {
                    const from = start + b * 10
                    return (
                      <div key={from} className="flex gap-px">
                        {Array.from(currentSeq.slice(from, from + 10)).map((char, k) => {
                          const pos = from + k + 1
                          return (
                            <AASpan
                              key={pos}
                              char={char}
                              position={pos}
                              className="w-4"
                              colorScheme={colorScheme}
                              colored={colored}
                              inRegion={seqType === "amino-acid" && inRegion(pos)}
                              mark={seqType === "amino-acid" ? markAt.get(pos) : undefined}
                              isSelected={isSelected(pos)}
                              muted={highlightActive && !isSelected(pos)}
                              onMouseDown={handleMouseDown(pos)}
                              onMouseEnter={handleMouseEnter(pos)}
                            />
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {containerWidth > 0 && !blocks && (
          <div className="p-3 space-y-2 font-mono">
            {rows.map((row, rowIdx) => (
              <div key={rowIdx}>
                {/* Ruler */}
                {showRuler && (
                  <RulerRow
                    startIdx={row.startIdx}
                    count={row.slice.length}
                    slotsPerLine={slotsPerLine}
                  />
                )}

                {/* AA spans */}
                <div className="mb-1.5">
                  <div
                    className={`grid gap-0.5 px-1.5`}
                    style={{
                      gridTemplateColumns: `repeat(${slotsPerLine}, 1fr)`,
                    }}
                  >
                    {row.slice.split("").map((char, i) => {
                      const pos = row.startIdx + i
                      return (
                        <AASpan
                          key={pos}
                          char={char}
                          position={pos}
                          colorScheme={colorScheme}
                          colored={colored}
                          inRegion={seqType === "amino-acid" && inRegion(pos)}
                          mark={seqType === "amino-acid" ? markAt.get(pos) : undefined}
                          isSelected={isSelected(pos)}
                          muted={highlightActive && !isSelected(pos)}
                          onMouseDown={handleMouseDown(pos)}
                          onMouseEnter={handleMouseEnter(pos)}
                        />
                      )
                    })}
                    {/* Padding slots to fill line */}
                    {Array.from({ length: row.pads }).map((_, i) => (
                      <span
                        key={`pad-${i}`}
                        className="inline-flex items-center justify-center h-6"
                        aria-hidden="true"
                      >
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Footer: length + selection bar ────────────────────────────────────── */}
      {/* ── Legend + footer (one row when filling) ─────────────────────────────── */}
      <div className={fill ? "flex flex-wrap items-center justify-between gap-x-6 shrink-0" : ""}>
      {(region || marks.length > 0) && seqType === "amino-acid" && (
        <div className="flex flex-wrap gap-x-3 gap-y-2 px-2 pt-3 text-[0.9375rem]" role="group" aria-label="Highlight in the sequence">
          {region && (
            <LegendToggle
              on={showRegion}
              onToggle={() => setShowRegion(v => !v)}
              swatch={{ background: "var(--core, oklch(0.72 0.11 185 / 0.24))", boxShadow: "0 3px 0 var(--core-strong, oklch(0.74 0.12 185))" }}
              title={`${showRegion ? "Hide" : "Show"} the ${(region.label || "region").toLowerCase()} in the sequence`}
            >
              {region.label || "Region"}, {region.start}–{region.end}
            </LegendToggle>
          )}
          {marks.length > 0 && (
            <LegendToggle
              on={showMarks}
              onToggle={() => setShowMarks(v => !v)}
              swatch={{ background: "var(--catalytic, var(--accent))" }}
              title={`${showMarks ? "Hide" : "Show"} the ${(marks[0].label || "marked residue").toLowerCase()}${marks.length > 1 ? "s" : ""} in the sequence`}
            >
              {marks[0].label ? `${marks[0].label[0].toUpperCase()}${marks[0].label.slice(1)}` : "Marked residue"}
              {marks.length > 1 ? "s" : ""}: {marks.map(m => `${m.char || ""}${m.pos}`).join(", ")}
            </LegendToggle>
          )}
        </div>
      )}

      <div className="flex items-center justify-between flex-wrap gap-2 text-sm text-muted-foreground p-2">
        {/* Length */}
        <span>
          Length:{" "}
          <span className="font-mono font-semibold text-foreground">
            {currentSeq.length}
          </span>{" "}
          {seqType === "nucleotide" ? "bp" : "aa"}
        </span>

        {/* Selection info */}
        {selectionInfo ? (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-foreground">
              {selectionInfo.lo}–{selectionInfo.hi} (
              {selectionInfo.slice.length}{" "}
              {seqType === "nucleotide" ? "bp" : "aa"})
            </span>
            <CopyButton
              text={selectionInfo.slice}
              label="Copy selection"
              title="Copy just the highlighted residues, without a header"
            />
            <button onClick={clearSelection} className="btn btn-ghost">
              Clear
            </button>
          </div>
        ) : (
          <span className="text-muted-foreground">
            Drag across residues to select a range
          </span>
        )}
      </div>
      </div>
    </div>
  )
}
