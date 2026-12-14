// src/pages/explore.js
//
// /explore: ways into PETadex v260701 without a query.
//   1. Find a protein: type or paste any identifier; its kind is detected as you type, and a protein's path through
//      the hierarchy is shown (and marked on the ladder).
//   Below it, two tabs (one shown at a time, kept in the URL hash):
//   2. The clustering hierarchy (figure 2c as a ladder): hover a level to see where it comes from by source; each
//      level links to its page on the wiki (Clustering-<Level>).
//   3. Reading an accession: the parts of a PETadex ID, one at a time, for the protein found in 1 (PL1 until then).
// Presents data only: no ranking, no featured enzymes. Data: GET /api/explore/* (static summaries + RDS).
import React, { useEffect, useState } from "react"
import { Link } from "gatsby"
import Seo from "../components/seo"
import Container from "../components/common/Container"
import config from "../config"
import HierarchyLadder, { CLUSTERING_WIKI } from "../components/explore/HierarchyLadder"
import IdentifierLookup, { pathOf } from "../components/explore/IdentifierLookup"
import AccessionAnatomy from "../components/explore/AccessionAnatomy"
import { useHashTab, TabBar, TabPanel } from "../components/common/Tabs"

// Shown in "Reading an accession" until the visitor looks something up.
const EXAMPLE_ID = "PL1"

function useJson(url) {
  const [s, setS] = useState({ status: "loading", data: null, error: null })
  useEffect(() => {
    let off = false
    fetch(url)
      .then(async r => {
        const b = await r.json().catch(() => ({}))
        if (!off) setS(r.ok ? { status: "ready", data: b, error: null } : { status: "error", data: null, error: b.error || `Request failed (${r.status})` })
      })
      .catch(() => !off && setS({ status: "error", data: null, error: "Could not reach the server." }))
    return () => { off = true }
  }, [url])
  return s
}

const TABS = [
  { id: "hierarchy", label: "The hierarchy" },
  { id: "accession", label: "Reading an accession" },
]
const TAB_IDS = TABS.map(t => t.id)

export default function ExplorePage() {
  const summary = useJson(`${config.apiUrl}/explore/summary`)
  const example = useJson(`${config.apiUrl}/sequence/${EXAMPLE_ID}`)
  const [found, setFound] = useState(null)
  // The open tab lives in the URL hash, so #hierarchy and #accession links keep working.
  const [tab, choose] = useHashTab(TAB_IDS)

  const s = summary.data
  const rec = found || example.data

  return (
    // One sans font for the whole page (shared links and tables default to mono); tabular figures keep numbers aligned.
    <Container size="wide" className="py-10 tabular-nums [&_*]:font-sans!">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-wider text-muted-foreground m-0">PETadex {s?.release || "v260701"}</p>
          <h1 className="text-3xl md:text-4xl font-bold text-foreground mt-1 mb-0">Explore the dataset</h1>
        </div>
        <Link to="/search" className="rounded-md border border-border px-4 py-2 text-base text-info hover:bg-secondary">Search by sequence →</Link>
      </header>

      {summary.status === "error" && <p className="text-base text-destructive mt-8">{summary.error}</p>}
      {summary.status === "loading" && <p className="text-base text-muted-foreground mt-8">Loading…</p>}

      {s && (
        <section id="lookup" className="scroll-mt-24 mt-10" aria-labelledby="lookup-h">
          <h2 id="lookup-h" className="text-xl font-semibold text-foreground mt-0 mb-3">Find a protein</h2>
          <IdentifierLookup domains={s.domains} onFound={setFound} />
        </section>
      )}

      {s && (
        <section className="mt-12">
          <TabBar tabs={TABS} active={tab} onChoose={choose} label="Explore views">
            {tab === "hierarchy" && (
              <a href={CLUSTERING_WIKI} target="_blank" rel="noopener noreferrer" className="pb-2 text-sm text-info hover:underline">
                How clustering works ↗<span className="sr-only"> (opens the PETadex wiki in a new tab)</span>
              </a>
            )}
          </TabBar>
          <TabPanel id="hierarchy" active={tab === "hierarchy"} onReveal={choose}>
            <HierarchyLadder summary={s} path={found ? pathOf(found, s.domains) : null} />
          </TabPanel>
          <TabPanel id="accession" active={tab === "accession"} onReveal={choose}>
            <AccessionAnatomy key={rec?.id} rec={rec} isExample={!found} />
          </TabPanel>
        </section>
      )}
    </Container>
  )
}

export const Head = () => (
  <Seo
    title="Explore the dataset"
    description="Browse PETadex without a query: the clustering hierarchy, protein to enzyme to family to superfamily to fold, and where each level comes from by source."
  />
)
