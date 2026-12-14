// frontend/src/templates/petadexSequence.js
//
// v260701 sequence page: /sequence/PL1, /sequence/NR223, /sequence/LG113721682.
// One request (GET /api/sequence/:id) returns everything the page shows: the stored record (sequence, catalytic
// core, clusters, origin), computed stats, the three cluster rows, the representative BioSample annotation (Logan)
// and curated structures (Plasticome / nr). Facts only; nothing here ranks or recommends.
//
// Layout: a header (id, source, release, evidence badge, name, organism; Search similar + Download FASTA), then one tab
// at a time: Overview (default; a scrolling summary, see SequenceOverview), Clusters, Origin, and Structure when there is one. The open tab is in the URL hash
// (/sequence/NR123#origin). Type and colour are scoped by .record-page in global.css.
import React, { useEffect, useMemo, useRef, useState } from "react"
import Seo from "../components/seo"
import Container from "../components/common/Container"
import config from "../config"
import StructurePanel from "../components/StructurePanel"
import SequenceSearch from "../components/search/SequenceSearch"
import SequenceClustersPanel from "../components/v260701/SequenceClustersPanel.jsx"
import SequenceOriginPanel from "../components/v260701/SequenceOriginPanel.jsx"
import SequenceOverview from "../components/v260701/SequenceOverview.jsx"
import PathStrip, { pathFromRecord } from "../components/explore/PathStrip"
import { SourceBadge, ExtLink, fmtInt } from "../components/v260701/common"
import { useHashTab, TabBar, TabPanel } from "../components/common/Tabs"

// The sequence itself, its core and residues live on Overview; #sequence (the old tab) falls back to it.
const TAB_LABELS = { overview: "Overview", clusters: "Clusters", origin: "Origin", structure: "Structure" }

/** The protein's name: its fold, or "Uncharacterized protein" without one. */
function proteinName(d) {
  const rows = d.cluster_rows || {}
  const fold = rows["90"]?.domain_name || rows["30"]?.domain_name || null
  return fold ? `${fold} domain protein` : "Protein without a recognized catalytic fold"
}

/** Where it comes from, in one line: the organism (linked to NCBI Taxonomy) or, for Logan, the runs. */
function originLine(d) {
  if (d.src === "LG") {
    const n = d.logan?.n_runs
    return <>Assembled from {n != null ? `${fmtInt(n)} public sequencing run${n === 1 ? "" : "s"}` : "public sequencing runs"}</>
  }
  const o = d.organism || {}
  const name = o.name || o.lca
  if (!name) return null
  return o.taxid
    ? <ExtLink href={`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${o.taxid}`}><i>{name}</i></ExtLink>
    : <i>{name}</i>
}

/**
 * How strong the functional evidence is: activity measured on PETadex plates (gene metadata for one of its
 * accessions), else the HMM-predicted catalytic core, else neither. Only accession-bearing sequences (Plasticome,
 * NCBI nr) can link to plate data in v260701.
 */
function useEvidence(d) {
  const [measured, setMeasured] = useState(false)
  const accs = (d?.accessions || []).slice(0, 5).join("|")
  useEffect(() => {
    if (!accs) return
    let off = false
    Promise.all(accs.split("|").map(a =>
      fetch(`${config.apiUrl}/gene-metadata/by-accession/${encodeURIComponent(a)}`)
        .then(r => (r.ok ? r.json() : [])).catch(() => [])))
      .then(lists => !off && setMeasured(lists.some(x => Array.isArray(x) && x.length > 0)))
    return () => { off = true }
  }, [accs])
  if (measured) return { label: "Measured activity", cls: "bg-success/15 text-success", title: "PETadex plate-assay data exists for this protein" }
  if (d?.core) return { label: "HMM-predicted", cls: "bg-info/15 text-info", title: "Catalytic core predicted by a component HMM; no activity measured" }
  return { label: "No catalytic core", cls: "bg-secondary text-muted-foreground", title: "No component HMM match" }
}

/**
 * Header actions. "Search similar sequences" opens a popout with the search form (SequenceSearch, embedded) already
 * holding this sequence as FASTA; the user submits it there and lands on the results. "Download FASTA" saves it.
 */
function Actions({ rec }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const fasta = `>${[rec.id, rec.accession].filter(Boolean).join(" ")}\n${rec.seq}`
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${fasta}\n`], { type: "text/plain" }))
    const a = Object.assign(document.createElement("a"), { href: url, download: `${rec.id}.fasta` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  // Close on a press outside the popout or on Escape (focus goes back to the button).
  useEffect(() => {
    if (!open) return
    const onDown = e => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    const onKey = e => {
      if (e.key === "Escape") {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const btn = "rounded-md border px-4 py-2 text-base font-medium cursor-pointer disabled:opacity-50 transition-colors"
  return (
    <div ref={rootRef} className="relative flex flex-wrap gap-2 shrink-0">
      <button ref={buttonRef} type="button" className={`${btn} border-foreground bg-foreground text-background hover:opacity-90`}
        disabled={!rec.seq || rec.seq.length < 10}
        aria-expanded={open} aria-controls="search-similar" aria-haspopup="dialog"
        onClick={() => setOpen(o => !o)}>
        Search similar sequences
      </button>
      <button type="button" className={`${btn} border-border-strong bg-transparent text-foreground hover:bg-surface-raised`}
        disabled={!rec.seq} onClick={download}>
        Download FASTA
      </button>
      {open && (
        <div id="search-similar" role="dialog" aria-label={`Search for sequences similar to ${rec.id}`}
          className="dropdown-in absolute right-0 top-full mt-2 z-50 w-[min(36rem,calc(100vw-2rem))] card p-5 shadow-xl text-left">
          <h2 className="text-xl font-semibold text-foreground m-0">Search similar sequences</h2>
          <p className="text-[0.9375rem] text-muted-foreground mt-1 mb-4">
            Searches PETadex for proteins similar to {rec.id}. Edit the sequence first if you only want part of it.
          </p>
          <SequenceSearch embedded initialSequence={fasta} />
        </div>
      )}
    </div>
  )
}

export default function PetadexSequenceTemplate({ pageContext }) {
  const id = String(pageContext?.sequenceId || "").trim().toUpperCase()
  const [data, setData] = useState(null)
  const [status, setStatus] = useState("loading")
  const [errorMsg, setErrorMsg] = useState(null)

  useEffect(() => {
    let cancelled = false
    setStatus("loading")
    fetch(`${config.apiUrl}/sequence/${encodeURIComponent(id)}`)
      .then(async res => {
        if (cancelled) return
        if (res.status === 404) return setStatus("notfound")
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          setErrorMsg(body.error || `Request failed (${res.status})`)
          return setStatus("error")
        }
        const d = await res.json()
        if (cancelled) return
        setData(d)
        setStatus("ready")
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg("Could not reach the PETadex server. Check your connection and reload the page.")
          setStatus("error")
        }
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const structureAcc = data?.pdb?.[0]?.accession || null
  const tabIds = useMemo(() => ["overview", "clusters", "origin", ...(structureAcc ? ["structure"] : [])], [structureAcc])
  const [tab, go] = useHashTab(tabIds)
  const evidence = useEvidence(data)
  const goAndShow = t => {
    go(t)
    document.getElementById("sequence-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  // Overview is a scrolling summary; the other tabs fit one screen on lg+ (see below).
  const oneScreen = tab !== "overview"

  if (status === "loading")
    return <Container size="wide" className="record-page py-20"><p className="rp-meta">Loading {id}…</p></Container>
  if (status === "notfound")
    return (
      <Container size="wide" className="record-page py-20">
        <h1 className="text-3xl font-semibold text-foreground m-0">Sequence not found</h1>
        <p className="rp-lede mt-3">
          <span className="font-mono">{id}</span> is not a sequence in PETadex release v260701. Check the identifier,
          or look it up on the Explore page.
        </p>
      </Container>
    )
  if (status === "error")
    return (
      <Container size="wide" className="record-page py-20">
        <h1 className="text-3xl font-semibold text-destructive m-0">This sequence could not be loaded</h1>
        <p className="rp-lede mt-3">{errorMsg}</p>
      </Container>
    )

  const tabs = tabIds.map(id => ({ id, label: TAB_LABELS[id] }))
  return (
    // Clusters, Origin, Structure on lg and up: the page is exactly one screen tall under the 4rem site header; the
    // open tab fills what is left and scrolls only inside its own boxes. Overview, and small screens, scroll as usual.
    <Container size="wide" className={`record-page py-6 lg:py-5 ${oneScreen ? "lg:h-[calc(100dvh-4rem)] lg:flex lg:flex-col" : ""}`}>
      <header className="flex flex-wrap lg:flex-nowrap items-end justify-between gap-x-8 gap-y-4 shrink-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="font-mono text-[2.25rem] leading-none font-bold text-foreground m-0 tracking-tight">{data.id}</h1>
            <SourceBadge src={data.src} />
            <span className="inline-flex items-center rounded-full border border-border-strong px-3 py-1 text-sm text-muted-foreground">
              Release {data.release || "v260701"}
            </span>
            <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${evidence.cls}`} title={evidence.title}>
              {evidence.label}
            </span>
          </div>
          <p className="text-xl text-foreground mt-3 mb-0">{proteinName(data)}</p>
          {originLine(data) && <p className="text-base text-secondary-foreground mt-1 mb-0">{originLine(data)}</p>}
        </div>
        <Actions rec={data} />
      </header>

      <section id="sequence-tabs" className={`mt-4 scroll-mt-24 ${oneScreen ? "lg:flex-1 lg:min-h-0 lg:flex lg:flex-col" : ""}`}>
        <TabBar tabs={tabs} active={tab} onChoose={go} label={`${data.id} details`} />

        <TabPanel id="overview" active={tab === "overview"} onReveal={go} className="pt-5">
          <SequenceOverview rec={data} go={goAndShow} />
        </TabPanel>

        <TabPanel id="clusters" active={tab === "clusters"} onReveal={go} className="pt-4 lg:h-full">
          <div className="flex flex-col gap-5">
            <PathStrip path={pathFromRecord(data, { linkSelf: false })} />
            <SequenceClustersPanel id={data.id} clusters={data.clusters} rows={data.cluster_rows} />
          </div>
        </TabPanel>

        {/* Lazy: a Logan origin loads its BioSample list when shown. */}
        <TabPanel id="origin" active={tab === "origin"} onReveal={go} lazy className="pt-4 lg:h-full">
          <SequenceOriginPanel rec={data} annotation={data.biosample_annotation} />
        </TabPanel>

        {structureAcc && (
          // Lazy: the 3D viewer is heavy, so it loads only when the tab is opened.
          <TabPanel id="structure" active={tab === "structure"} onReveal={go} lazy className="pt-4 lg:h-full">
            <p className="rp-lede mt-0 mb-3">
              {/colabfold|alphafold|esmfold/i.test(data.pdb[0].technique || "")
                ? `A predicted model of ${data.pdb[0].accession}, from ${data.pdb[0].technique.replace(/v(\d)/, " v$1")}.`
                : `Structure of ${data.pdb[0].accession}.`}
            </p>
            <StructurePanel accession={structureAcc} bare height="max(20rem, calc(100dvh - 23.5rem))" />
          </TabPanel>
        )}
      </section>
    </Container>
  )
}

export const Head = ({ params, pageContext }) => {
  const id = String(params?.sequenceId || pageContext?.sequenceId || "Sequence").toUpperCase()
  return (
    <Seo
      title={`${id} - PETadex sequence`}
      description={`PETadex v260701 sequence ${id}: catalytic core and residues, annotated sequence, 90/60/30 % identity clusters, origin and sample metadata.`}
    />
  )
}
