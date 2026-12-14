// frontend/src/components/explore/AccessionAnatomy.jsx
//
// "Reading an accession" on /explore: a PETadex catalytic-core ID taken apart, one numbered part at a time, for the
// protein the visitor looked up (or PL1 as the example). The core ID is the first token of every PETadex FASTA
// header: {petadex_id}|{hmm}|{hmm_evalue}|{hmm_start}|{hmm_end}|{component}. Below it: how clusters are named, and
// the protein's other names (external accessions for PL/NR, the source contig for LG).
// Sources: wiki Clustering, Clustering-Protein, Clustering-Domain; vault "Sequence Release v260701 / 01 Header Schema".
import React, { useState } from "react"
import { SOURCES } from "../../utils/identifierDetect"
import { SOURCE_COLORS } from "../v260701/SourceSplit"
import { fmtInt, ncbiProtein, ncbiSra, clusterHref } from "../v260701/common"
import { Link } from "gatsby"
import Pager, { usePage } from "../common/Pager"

/** 3.4e-6 -> "3.4e-06": scientific notation with a two-digit exponent, as HMMER and the PETadex files write it. */
function evText(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n === 0 || (n >= 1e-3 && n < 1e4)) return String(v)
  const [m, e] = n.toExponential().split("e")
  const x = Math.abs(Number(e))
  return `${m}e${Number(e) < 0 ? "-" : "+"}${String(x).padStart(2, "0")}`
}

/** 9.3e-40 -> "9.3 × 10⁻⁴⁰" */
function sci(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n === 0) return String(v)
  const [m, e] = n.toExponential(1).split("e")
  const sup = String(Number(e)).replace(/[-0-9]/g, c => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".indexOf(c)])
  return `${m} × 10${sup}`
}

function parts(rec) {
  const src = rec.src
  const num = rec.id.slice(2)
  const c = rec.core || {}
  const s = SOURCES[src]
  return [
    {
      key: "src", text: src, name: "Source",
      body: <><b>PL</b> {SOURCES.PL.name}, <b>NR</b> {SOURCES.NR.name} or <b>LG</b> {SOURCES.LG.name}. This one is from {s.name}.</>,
    },
    {
      key: "num", text: num, name: "Protein number",
      body: <>Numbered from 1 within each source, so PL223 and NR223 are different proteins. Prefix + number is the PETadex ID, <b>{rec.id}</b>.</>,
    },
    {
      key: "hmm", text: c.hmm, name: "Core model",
      body: <>The PETadex HMM that found the catalytic core. A suffix (C001-3) marks a sub-model.</>,
    },
    {
      key: "ev", text: evText(c.evalue), name: "Match e-value",
      body: <>{sci(c.evalue)}: how often a match this good turns up by chance. Smaller is stronger.</>,
    },
    {
      key: "pos", text: [String(c.start), String(c.end)], name: "Core position",
      body: <>Residues {fmtInt(c.start)}–{fmtInt(c.end)} of {fmtInt(rec.length)}. Cluster identity is measured over the core only.</>,
    },
    {
      key: "comp", text: c.component, name: "Component",
      body: <>Known-enzyme group (C001–C046); it fixes the fold. A protein with two cores has one ID per component.</>,
    },
  ]
}

function Marker({ n, on }) {
  return (
    <span aria-hidden="true" className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-sm font-semibold shrink-0 ${on ? "bg-info text-background" : "bg-secondary text-secondary-foreground"}`}>
      {n}
    </span>
  )
}

function Accessions({ list }) {
  const pg = usePage(list, 12)
  return (
    <>
      <ul className="list-none m-0 p-0 flex flex-wrap gap-x-3 gap-y-1 text-base">
        {pg.rows.map(a => (
          <li key={a}><a href={ncbiProtein(a)} target="_blank" rel="noopener noreferrer" className="text-info hover:underline">{a} ↗</a></li>
        ))}
      </ul>
      <Pager {...pg} label="accessions" />
    </>
  )
}

export default function AccessionAnatomy({ rec, isExample }) {
  const [sel, setSel] = useState(0)
  const [hot, setHot] = useState(null)
  if (!rec?.core) return <p className="text-base text-muted-foreground m-0">Loading…</p>
  const ps = parts(rec)
  const shown = hot ?? sel
  const p = ps[shown]
  const hover = i => ({ onMouseEnter: () => setHot(i), onMouseLeave: () => setHot(null) })

  // The ID as written: PL 1 | C001 | 9.3e-40 | 48 | 261 | C001 (no "|" between prefix and number).
  const segs = []
  ps.forEach((part, i) => {
    const texts = Array.isArray(part.text) ? part.text : [part.text]
    texts.forEach((t, j) => {
      if (i > 1 || j > 0) segs.push({ sep: true, key: `sep-${i}-${j}` })
      segs.push({ part, i, t, key: `${part.key}-${j}` })
    })
  })

  const levels = [[90, "enzyme"], [60, "family"], [30, "superfamily"]]
  const navBtn = "rounded-md border border-border px-3 py-1.5 text-base text-info hover:bg-secondary disabled:opacity-40 disabled:hover:bg-transparent"

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_480px] gap-6 items-start">
      <div>
        <p className="text-sm text-muted-foreground mt-0 mb-2">
          {isExample ? "Example: " : ""}{rec.id}'s catalytic-core ID. Click a part.
        </p>
        <p className="m-0 text-2xl sm:text-3xl font-semibold text-foreground break-all leading-relaxed">
          {segs.map(sg => sg.sep
            ? <span key={sg.key} aria-hidden="true" className="text-muted-foreground font-normal px-0.5">|</span>
            : (
              <button key={sg.key} type="button" onClick={() => setSel(sg.i)} {...hover(sg.i)} aria-label={`${sg.part.name}: ${sg.t}`}
                className={`relative inline-block rounded px-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-info ${shown === sg.i ? "bg-info/20" : "hover:bg-info/10"}`}
                style={sg.part.key === "src" ? { color: SOURCE_COLORS[rec.src] } : undefined}>
                <sup className="text-sm font-normal text-muted-foreground mr-0.5">{sg.i + 1}</sup>{sg.t}
              </button>
            ))}
        </p>

        <div className="card p-5 mt-5" aria-live="polite">
          <div className="flex items-center gap-3">
            <Marker n={shown + 1} on />
            <h3 className="m-0 text-xl font-semibold text-foreground">
              {p.name} <span className="font-normal text-muted-foreground">{Array.isArray(p.text) ? p.text.join(" – ") : p.text}</span>
            </h3>
          </div>
          <p className="text-base text-secondary-foreground mt-2 mb-0">{p.body}</p>
          <div className="flex items-center justify-between mt-4">
            <button type="button" className={navBtn} onClick={() => setSel(sel - 1)} disabled={sel === 0}>‹ Prev</button>
            <span className="flex gap-1.5" aria-hidden="true">
              {ps.map((x, i) => (
                <button key={x.key} type="button" tabIndex={-1} title={x.name} onClick={() => setSel(i)}
                  className={`w-2 h-2 rounded-full ${i === sel ? "bg-info" : "bg-secondary"}`} />
              ))}
            </span>
            <button type="button" className={navBtn} onClick={() => setSel(sel + 1)} disabled={sel === ps.length - 1}>Next ›</button>
          </div>
        </div>
      </div>

      <div className="space-y-4 w-full max-w-[480px] mx-auto lg:max-w-none">
        <div className="card p-7">
          <h3 className="m-0 text-2xl font-semibold text-foreground">Cluster names</h3>
          <p className="text-base text-secondary-foreground mt-2 mb-3">Named after their centroid protein, plus the level.</p>
          <ul className="list-none m-0 p-0 space-y-1.5 text-base">
            {levels.map(([l, word]) => {
              const id = rec.clusters?.[`c${l}`]
              return id ? (
                <li key={l} className="flex flex-wrap gap-x-2">
                  <span className="w-40 text-muted-foreground">{l} % {word}</span>
                  <Link to={clusterHref(l, id)} className="text-info hover:underline">/cluster/{l}/{id}</Link>
                  {id === rec.id && <span className="text-muted-foreground">(centroid)</span>}
                </li>
              ) : null
            })}
          </ul>
        </div>

        <div className="card p-7">
          <h3 className="m-0 text-2xl font-semibold text-foreground">Other names for {rec.id}</h3>
          {rec.src === "LG" ? (
            rec.logan ? (
              <>
                <p className="text-base text-secondary-foreground mt-2 mb-3">No external accession; traced to its source contig:</p>
                <p className="text-xl font-semibold text-foreground m-0 break-all">{rec.logan.run}_{rec.logan.contig}</p>
                <ul className="list-none m-0 mt-2 p-0 space-y-1 text-base text-secondary-foreground">
                  <li><b className="text-foreground">{rec.logan.run}</b> SRA run (<a href={ncbiSra(rec.logan.run)} target="_blank" rel="noopener noreferrer" className="text-info hover:underline">NCBI ↗</a>)</li>
                  <li><b className="text-foreground">{rec.logan.contig}</b> contig in that run</li>
                  {rec.logan.ka != null && <li><b className="text-foreground">{rec.logan.ka}</b> k-mer abundance</li>}
                </ul>
              </>
            ) : <p className="text-base text-secondary-foreground mt-2 mb-0">No external accession.</p>
          ) : (
            <>
              <p className="text-base text-secondary-foreground mt-2 mb-3">
                {rec.n_accessions > 1 ? `${fmtInt(rec.n_accessions)} accessions` : "Accessions"}; the lookup finds {rec.id} by any of them.
              </p>
              <Accessions list={rec.accessions || (rec.accession ? [rec.accession] : [])} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
