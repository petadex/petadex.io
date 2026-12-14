import React, { useMemo } from "react"

// ── Selection state helpers ────────────────────────────────────────────────────

export function normalizeRange(a, b) {
  return a <= b ? [a, b] : [b, a]
}

// ── Constants ──────────────────────────────────────────────────────────────────
export const SLOT_WIDTH = 16  // px — must match base font size
const MAX_SLOTS_PER_LINE = 50;

// ── Compute how many AA slots fit in the container ────────────────────────────
export function useSlotsPerLine(containerWidth) {
  const slotsPerLine = useMemo(
    () => Math.min(MAX_SLOTS_PER_LINE, Math.floor(containerWidth / SLOT_WIDTH)),
    [containerWidth],
  )

  return Math.max(1, slotsPerLine);
}

// ── Split sequence into rows ───────────────────────────────────────────────────
export function useSequenceRows(sequence, slotsPerLine) {
  return useMemo(() => {
    if (!sequence?.length || slotsPerLine <= 0) return []
    const rows = []
    for (let pos = 0; pos < sequence.length; pos += slotsPerLine) {
      const slice = sequence.slice(pos, pos + slotsPerLine)
      rows.push({
        startPos: pos,           // 0-based
        startIdx: pos + 1,       // 1-based position label
        slice,
        pads: slotsPerLine - slice.length,
      })
    }
    return rows
  }, [sequence, slotsPerLine])
}

// ── Ruler row — shows 1, every 5 (minor), every 10 (major bold) ───────────────
export const RulerRow = React.memo(({ startIdx, count, slotsPerLine }) => {
  const ticks = []
  for (let i = 0; i < count; i++) {
    const pos = startIdx + i
    ticks.push({ pos, isMajor: pos % 10 === 0, isMinor: pos === 1 || pos % 5 === 0 })
  }
  // Pad remainder
  for (let i = count; i < slotsPerLine; i++) {
    ticks.push({ pos: null })
  }

  return (
    <div className={`grid gap-0.5 px-1.5 justify-items-center`} style={{ gridTemplateColumns: `repeat(${slotsPerLine}, 1fr)` }} >
      {ticks.map((tick, i) => (
        <span
          key={i}
          className={[
            "w-auto font-mono tabular-nums",
            tick.isMajor || tick.pos === 1 ? "text-[0.8125rem] text-muted-foreground" : "",
          ].join(" ")}
        >
          {tick.isMajor || tick.pos === 1 ? tick.pos : ""}
        </span>
      ))}
    </div>
  )
})

// ── Single AA span ─────────────────────────────────────────────────────────────
export const AASpan = React.memo(
  ({ char, position, colorScheme, colored = true, inRegion, mark, isSelected, muted, onMouseDown, onMouseEnter, className = "" }) => {
    // mark: a catalytic residue (solid catalytic red, light text) — always shown, coloured or not.
    // inRegion: inside the annotated region (catalytic core). Every residue in it, marked or not, coloured or not,
    // carries a bar in --core-strong just beneath the cell, so the core reads as one unbroken span whatever the
    // residue's fill; plain residues are also tinted --core. Pass the region's label (a string) to name it in the
    // tooltip.
    const bg = mark
      ? "var(--catalytic, var(--accent))"
      : colored
        ? colorScheme?.[char] || "var(--surface-sunken)"
        : inRegion
          ? "var(--core, oklch(0.72 0.11 185 / 0.24))"
          : "transparent"
    const textColor = mark ? "text-white" : colored ? "text-gray-800" : "text-foreground"
    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions
      <span
        className={[
          "inline-flex items-center justify-center h-6",
          "font-mono text-sm font-semibold rounded-xs shrink-0 cursor-pointer",
          "transition-all select-none",
          className,
          textColor,
          mark ? "font-bold" : "",
          isSelected
            ? "outline-2 outline-foreground outline-offset-1"
            : muted
              ? "opacity-50 hover:opacity-100"
              : "hover:outline hover:outline-foreground/40",
        ].join(" ")}
        style={{
          backgroundColor: bg,
          boxShadow: inRegion ? "0 3px 0 var(--core-strong, oklch(0.74 0.12 185))" : undefined,
        }}
        data-pos={position}
        onMouseDown={onMouseDown}
        onMouseEnter={onMouseEnter}
        title={`${char}${position}${mark ? `, ${mark}` : ""}${inRegion ? `, in ${typeof inRegion === "string" ? inRegion.toLowerCase() : "region"}` : ""}`}
      >
        {char}
      </span>
    )
  },
)
