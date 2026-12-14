// frontend/src/components/v260701/SequenceOverview.jsx
//
// The Overview tab of a v260701 sequence page: a summary that leads into the other tabs, top to bottom —
//   key facts (length, component, its three clusters, where it was found, Plasticome relatives),
//   feature tracks (ruler, HMM domain, catalytic residues),
//   the sequence (blocks of ten, only annotated features coloured),
//   the HMM evidence, Plasticome relatives (cluster membership, not a nearest-hit search),
//   an origin preview, a structure thumbnail (only when a model exists),
//   and computed properties beside cross-references.
// Built from the shared components (Fields, Card, HistogramBars, CatalyticDomainsPanel, RecordSequence,
// ComputedStatsPanel, MetadataMap, StructurePanel). The record comes from GET /api/sequence/:id; relatives and Logan
// samples are fetched here. Facts only, nothing ranked.
import React, { useEffect, useRef, useState } from "react"
import { Link } from "gatsby"
import config from "../../config"
import CatalyticDomainsPanel from "../corpus/CatalyticDomainsPanel.jsx"
import ComputedStatsPanel from "../corpus/ComputedStatsPanel.jsx"
import RecordSequence, { useCoreDomains } from "./RecordSequence.jsx"
import MetadataMap from "../MetadataMap"
import StructurePanel from "../StructurePanel"
import {
  Card, Fields, ExtLink, HistogramBars, ClusterLink, SequenceLink, fmtInt, clusterHref,
  ncbiProtein, ncbiSra, SOURCE_LABELS,
} from "./common"

const pretty = s => (s ? String(s).replace(/_/g, " ") : s)
const LEVEL_NAME = { 90: "enzyme", 60: "family", 30: "superfamily" }

const getJson = url => fetch(url).then(r => (r.ok ? r.json() : Promise.reject(r.status)))

/**
 * Plasticome sequences in the same enzyme (90 %) cluster, other than this one. Within a 90 % cluster the members are
 * ranked centroid first, then Plasticome, so the first n_pl + 1 members hold them all. Each is checked for measured
 * activity (gene metadata by accession).
 */
function usePlasticomeRelatives(rec) {
  const c90 = rec.clusters?.c90
  const nPl = rec.cluster_rows?.["90"]?.n_pl || 0
  const [state, setState] = useState({ status: nPl ? "loading" : "ready", items: [] })
  useEffect(() => {
    if (!c90 || !nPl) return setState({ status: "ready", items: [] })
    let off = false
    getJson(`${config.apiUrl}/cluster/90/${encodeURIComponent(c90)}/members?limit=${Math.min(nPl + 1, 21)}`)
      .then(async d => {
        const ids = d.members.filter(m => m.source === "PL" && m.id !== rec.id).map(m => m.id).slice(0, 6)
        const items = await Promise.all(ids.map(async id => {
          const r = await getJson(`${config.apiUrl}/sequence/${id}`).catch(() => null)
          const genes = r?.accession
            ? await getJson(`${config.apiUrl}/gene-metadata/by-accession/${encodeURIComponent(r.accession)}`).catch(() => [])
            : []
          return { id, organism: r?.organism?.name || r?.organism?.lca, accession: r?.accession, measured: Array.isArray(genes) && genes.length > 0 }
        }))
        if (!off) setState({ status: "ready", items })
      })
      .catch(() => !off && setState({ status: "error", items: [] }))
    return () => { off = true }
  }, [c90, nPl, rec.id])
  return state
}

/** The BioSamples a Logan sequence was found in (for the origin preview's map); none for other sources. */
function useSamples(rec) {
  const [samples, setSamples] = useState(null)
  useEffect(() => {
    if (rec.src !== "LG") return
    let off = false
    getJson(`${config.apiUrl}/sequence/${encodeURIComponent(rec.id)}/samples`)
      .then(d => !off && setSamples(d.samples || []))
      .catch(() => !off && setSamples([]))
    return () => { off = true }
  }, [rec.id, rec.src])
  return samples
}

/** True once the referenced element is near the viewport (mounts the 3D structure thumbnail lazily). */
function useNearViewport() {
  const ref = useRef(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "300px" })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  return [ref, near]
}

export default function SequenceOverview({ rec, go }) {
  const rows = rec.cluster_rows || {}
  const domains = useCoreDomains(rec)
  const [selection, setSelection] = useState(null)
  const pickResidue = pos => setSelection({ start: pos, end: pos, label: "residue" })
  const relatives = usePlasticomeRelatives(rec)
  const samples = useSamples(rec)
  const [structRef, structNear] = useNearViewport()
  const pdb = rec.pdb?.[0]
  const l = rec.logan || {}

  // Plasticome members at each level (other than this sequence when it is one).
  const plAt = level => Math.max(0, (rows[String(level)]?.n_pl || 0) - (rec.src === "PL" ? 1 : 0))
  const nearestPlLevel = [90, 60, 30].find(level => plAt(level) > 0)
  const clusterFact = level => {
    const id = rec.clusters?.[`c${level}`]
    const n = rows[String(level)]?.member_count
    return id ? <><ClusterLink level={level} id={id} /> <span className="text-muted-foreground">({fmtInt(n)})</span></> : null
  }
  const nCats = Object.keys(l.profile_hist || {}).length
  const foundIn = rec.src === "LG"
    ? `${fmtInt(l.n_biosamples) ?? "?"} BioSample${l.n_biosamples === 1 ? "" : "s"}, ${nCats || "no"} environment categor${nCats === 1 ? "y" : "ies"}`
    : rows["90"]?.t3_n_biosamples != null
      ? `${fmtInt(rows["90"].t3_n_biosamples)} BioSamples, via its enzyme cluster`
      : null
  const points = (samples || [])
    .filter(s => s.latitude != null && s.longitude != null)
    .map(s => ({ latitude: s.latitude, longitude: s.longitude, accession: rec.id, country: s.country, biome: pretty(s.profile), organism: s.isolation_source }))

  return (
    <div className="space-y-6">
      {/* 2. Key facts */}
      <section className="card p-5" aria-label="Key facts">
        <Fields cols="wide" rows={[
          ["Length", `${fmtInt(rec.length)} residues`],
          ["Component", rec.core?.component ? <span className="font-mono">{rec.core.component}</span> : "None"],
          ["Enzyme cluster (90 %)", clusterFact(90)],
          ["Family (60 %)", clusterFact(60)],
          ["Superfamily (30 %)", clusterFact(30)],
          ["Found in", foundIn],
          ["Plasticome relatives", nearestPlLevel
            ? `${fmtInt(plAt(nearestPlLevel))} in its ${LEVEL_NAME[nearestPlLevel]} cluster`
            : "None in its superfamily"],
        ]} />
      </section>

      {/* 3. Feature tracks */}
      <CatalyticDomainsPanel
        show="tracks"
        orfId={rec.id}
        seqLength={rec.length}
        onSelectDomain={setSelection}
        onSelectResidue={pickResidue}
        domains={domains}
        domainColor="var(--core-strong)"
        domainInk="var(--core-ink)"
        title="Features"
        note="Select the domain or a catalytic residue to highlight it in the sequence."
      />

      {/* 4. Sequence */}
      <RecordSequence rec={rec} highlightRange={selection} />

      {/* 5. Evidence */}
      {rec.core && (
        <CatalyticDomainsPanel
          show="evidence"
          orfId={rec.id}
          seqLength={rec.length}
          onSelectResidue={pickResidue}
          domains={domains}
          title="Evidence"
          note={`The match of PETadex v260701 component model ${rec.core.hmm || rec.core.component} that defines the catalytic core. Match states are the model columns of the catalytic residues.`}
        />
      )}

      {/* 6. Plasticome relatives (cluster membership; v260701 has no nearest-hit table) */}
      {nearestPlLevel && (
        <Card
          title="Plasticome relatives"
          note="Curated Plasticome enzymes that share a cluster with this sequence. This is cluster membership, not a nearest-match search, so no percent identity is given."
        >
          {plAt(90) > 0 && (
            <>
              <h3 className="text-base font-semibold text-foreground mt-0 mb-2">In its enzyme cluster (90 % identity)</h3>
              {relatives.status === "loading" && <p className="text-[0.9375rem] text-muted-foreground m-0">Loading relatives…</p>}
              {relatives.status === "error" && <p className="text-[0.9375rem] text-muted-foreground m-0">The relatives could not be loaded. Reload the page to try again.</p>}
              {relatives.status === "ready" && (
                <ul className="list-none m-0 p-0 divide-y divide-border">
                  {relatives.items.map(r => (
                    <li key={r.id} className="py-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <SequenceLink id={r.id} />
                      {r.organism && <i className="text-foreground">{r.organism}</i>}
                      {r.measured
                        ? <Link to={`/sequence/${r.id}`} className="text-sm rounded-full bg-success/15 text-success px-2.5 py-0.5">Activity measured</Link>
                        : <span className="text-sm text-muted-foreground">No activity data</span>}
                    </li>
                  ))}
                  {plAt(90) > relatives.items.length && (
                    <li className="py-2 text-[0.9375rem] text-muted-foreground">
                      and {fmtInt(plAt(90) - relatives.items.length)} more in <ClusterLink level={90} id={rec.clusters.c90} />
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
          <p className={`text-[0.9375rem] text-muted-foreground mb-0 ${plAt(90) > 0 ? "mt-4" : "mt-0"}`}>
            {[60, 30].map(level => (
              <React.Fragment key={level}>
                {level === 30 && " "}
                {fmtInt(plAt(level))} Plasticome enzyme{plAt(level) === 1 ? "" : "s"} in its {LEVEL_NAME[level]} cluster{" "}
                <Link to={clusterHref(level, rec.clusters?.[`c${level}`])} className="rp-link font-mono">{rec.clusters?.[`c${level}`]}</Link>.
              </React.Fragment>
            ))}
          </p>
        </Card>
      )}

      {/* 7. Origin preview, 8. Structure */}
      <div className={`grid grid-cols-1 ${pdb ? "lg:grid-cols-2" : ""} gap-6`}>
        <Card title="Origin">
          {rec.src === "LG" ? (
            <>
              <Fields cols={2} rows={[
                ["Found in", `${fmtInt(l.n_runs) ?? "?"} run${l.n_runs === 1 ? "" : "s"}, ${fmtInt(l.n_biosamples) ?? "?"} BioSample${l.n_biosamples === 1 ? "" : "s"}, ${fmtInt(l.n_bioprojects) ?? "?"} BioProject${l.n_bioprojects === 1 ? "" : "s"}`],
                ["Most common environment", pretty(l.profile_dominant)],
              ]} />
              {l.profile_hist && nCats > 1 && (
                <div className="mt-5"><HistogramBars hist={l.profile_hist} /></div>
              )}
              {points.length > 0 && (
                <div className="mt-5">
                  <MetadataMap points={points} height="16rem" />
                  <p className="text-sm text-muted-foreground mt-2 mb-0">{fmtInt(points.length)} BioSample{points.length === 1 ? "" : "s"} with stated coordinates.</p>
                </div>
              )}
            </>
          ) : (
            <Fields cols={2} rows={[
              ["Organism", rec.organism?.name || rec.organism?.lca ? <i>{rec.organism.name || rec.organism.lca}</i> : null],
              ["Lineage", [rec.organism?.superkingdom, rec.organism?.phylum, rec.organism?.class].filter(Boolean).join(" › ") || null],
              ["Country (NCBI record)", rec.nr_record?.country],
              ["Its enzyme cluster in samples", rows["90"]?.t3_n_biosamples != null
                ? `${fmtInt(rows["90"].t3_n_biosamples)} BioSamples, mostly ${pretty(rows["90"].t3_prof_dominant) || "unclassified"}`
                : null],
            ]} />
          )}
          <button type="button" className="rp-link mt-5 text-[0.9375rem]" onClick={() => go("origin")}>All origin details</button>
        </Card>

        {pdb && (
          <Card title="Structure">
            <div ref={structRef} className="min-h-[18rem]">
              {structNear && <StructurePanel accession={pdb.accession} bare height="18rem" />}
            </div>
            <p className="text-[0.9375rem] text-muted-foreground mt-3 mb-0">
              {/colabfold|alphafold|esmfold/i.test(pdb.technique || "") ? "Predicted model" : "Structure"} of {pdb.accession}
              {pdb.technique ? `, ${pdb.technique.replace(/v(\d)/, " v$1")}` : ""}.
            </p>
            <button type="button" className="rp-link mt-3 text-[0.9375rem]" onClick={() => go("structure")}>Open the structure viewer</button>
          </Card>
        )}
      </div>

      {/* 9. Footer: computed properties, cross-references */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ComputedStatsPanel compact computed={rec.computed} length={rec.length} />
        <Card title="Cross-references">
          <Fields cols={2} rows={[
            ["NCBI protein", rec.accessions?.length ? (
              <span className="font-mono">
                {rec.accessions.slice(0, 4).map((a, i) => (
                  <React.Fragment key={a}>{i > 0 && ", "}<ExtLink href={ncbiProtein(a)}>{a}</ExtLink></React.Fragment>
                ))}
                {rec.n_accessions > 4 ? <span className="text-muted-foreground"> and {fmtInt(rec.n_accessions - 4)} more</span> : null}
              </span>
            ) : null],
            ["NCBI taxonomy", rec.organism?.taxid ? <ExtLink href={`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${rec.organism.taxid}`}>{rec.organism.taxid}</ExtLink> : null],
            ["Logan contig", rec.src === "LG" && l.contig ? <span className="font-mono">{l.contig}</span> : null],
            ["Logan run", rec.src === "LG" && l.run ? <ExtLink href={ncbiSra(l.run)}>{l.run}</ExtLink> : null],
            ["Source", SOURCE_LABELS[rec.src] || rec.src],
            ["Release", `PETadex ${rec.release || "v260701"}`],
          ]} />
          <p className="text-[0.9375rem] text-muted-foreground mt-5 mb-0">
            To cite this record: PETadex {rec.release || "v260701"}, sequence {rec.id}, https://petadex.net/sequence/{rec.id}.{" "}
            <Link to="/#cite" className="rp-link">How to cite PETadex</Link>
          </p>
        </Card>
      </div>
    </div>
  )
}
