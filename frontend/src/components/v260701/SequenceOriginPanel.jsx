// frontend/src/components/v260701/SequenceOriginPanel.jsx
//
// Where a v260701 sequence comes from. Facts only, each labelled with its source.
//   Plasticome / NCBI nr: protein accessions, organism (Tier 2 taxonomy over the accessions), and the BLAST-nr
//     record fields where PETadex holds one.
//   Logan: a deduplicated protein that can be assembled from many runs. Shows the representative contig, how many
//     runs / BioSamples / BioProjects carry it, the representative BioSample's stated annotation, and the
//     environment-category histogram over its BioSamples, and the BioSample list (loaded when the panel is
//     shown, 25 per page).
import React, { useEffect, useState } from "react"
import Pager, { usePage } from "../common/Pager"
import { categoryWithShare } from "../../utils/environmentCategory"
import config from "../../config"
import {
  Card, Fields, ExtLink, HistogramBars, fmtInt, fmtNum, fmtPct, ncbiProtein, ncbiSra, ncbiBiosample, ncbiBioproject,
} from "./common"

function AccessionList({ accessions, n }) {
  if (!accessions?.length) return null
  return (
    <span className="font-mono text-base leading-7">
      {accessions.map((a, i) => (
        <React.Fragment key={a}>
          {i > 0 && ", "}
          <ExtLink href={ncbiProtein(a)}>{a}</ExtLink>
        </React.Fragment>
      ))}
      {n > accessions.length && <span className="text-muted-foreground"> … and {fmtInt(n - accessions.length)} more</span>}
    </span>
  )
}

function ProteinOrigin({ rec }) {
  const o = rec.organism || {}
  const nr = rec.nr_record || {}
  const lineage = [o.superkingdom, o.phylum, o.class, o.order, o.family, o.genus].filter(Boolean).join(" › ")
  return (
    <>
      <Fields rows={[
        ["Accessions (identical protein)", <AccessionList accessions={rec.accessions} n={rec.n_accessions} />],
        ["Organism", o.name || o.lca ? `${o.name || o.lca}${o.n_taxids > 1 ? ` (most common of ${o.n_taxids} taxa; LCA ${o.lca} at ${o.lca_rank})` : ""}` : null],
        ["Lineage", lineage || null],
        ["NCBI taxonomy id", o.taxid ? <ExtLink href={`https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?id=${o.taxid}`}>{o.taxid}</ExtLink> : null],
        ["Definition", nr.definition],
        ["Reference", nr.journal],
        ["Country", nr.country],
      ]} />
      <p className="rp-fine mt-6 mb-0"
        title={`Organism from NCBI taxonomy over the protein's accessions. Definition, reference and country come from the BLAST-nr record${nr.accession ? ` for ${nr.accession}` : ""} when PETadex holds one.`}>
        Sources: NCBI taxonomy, BLAST-nr record.
      </p>
    </>
  )
}

function SampleRows({ data }) {
  const s = data?.samples || []
  const pg = usePage(s, 25)
  const total = data?.n_biosamples || s.length
  return (
    <div className="overflow-x-auto lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
      <p className="rp-fine mt-0 mb-3">
        {fmtInt(total)} BioSample{total === 1 ? "" : "s"}{s.length < total ? `; the ${fmtInt(s.length)} with the most runs are listed` : ""}.
      </p>
      <table className="w-full text-[0.9375rem] m-0">
        <thead>
          <tr className="text-left">
            <th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong">BioSample</th><th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong">BioProject</th>
            <th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong text-right">Runs</th><th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong">Category</th>
            <th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong">Isolation source</th><th className="py-2 pr-4 pl-0 font-normal text-sm text-muted-foreground border-b border-border-strong">Country</th>
          </tr>
        </thead>
        <tbody>
          {pg.rows.map(r => (
            <tr key={r.biosample}>
              <td className="py-2 pr-4 pl-0 font-mono"><ExtLink href={ncbiBiosample(r.biosample)}>{r.biosample}</ExtLink></td>
              <td className="py-2 pr-4 pl-0 font-mono">{r.bioproject}</td>
              <td className="py-2 pr-4 pl-0 text-right">{fmtInt(r.n_runs)}</td>
              <td className="py-2 pr-4 pl-0">{r.profile ? String(r.profile).replace(/_/g, " ") : null}</td>
              <td className="py-2 pr-4 pl-0">{r.isolation_source}</td>
              <td className="py-2 pr-4 pl-0">{r.country}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager {...pg} label="BioSamples" />
    </div>
  )
}

/** The BioSamples this sequence was found in. Fetched when mounted: the page mounts the Origin tab on first open. */
function SampleList({ id }) {
  const [state, setState] = useState({ status: "loading", data: null })
  useEffect(() => {
    let off = false
    setState({ status: "loading", data: null })
    fetch(`${config.apiUrl}/sequence/${encodeURIComponent(id)}/samples`)
      .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(data => !off && setState({ status: "ready", data }))
      .catch(() => !off && setState({ status: "error", data: null }))
    return () => { off = true }
  }, [id])
  return (
    <div className="flex flex-col lg:flex-1 lg:min-h-0">
      <h3 className="rp-h3 mb-3 shrink-0">BioSamples it was found in</h3>
      {state.status === "loading" && <p className="rp-meta m-0">Loading samples…</p>}
      {state.status === "error" && <p className="rp-meta m-0">The sample list could not be loaded. Reload the page to try again.</p>}
      {state.status === "ready" && <SampleRows data={state.data} />}
    </div>
  )
}

function LoganOrigin({ rec, annotation }) {
  const l = rec.logan || {}
  const a = annotation || {}
  const coords = a.latitude != null && a.longitude != null ? `${fmtNum(a.latitude, 3)}, ${fmtNum(a.longitude, 3)}` : null
  return (
    // lg+: two columns so the tab fits one screen; the sample list scrolls inside the right column.
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-10 lg:h-full lg:min-h-0">
      <div className="space-y-8 lg:min-h-0 lg:overflow-y-auto">
      <div>
        <h3 className="rp-h3 mb-4">Assembly</h3>
        <Fields cols={3} rows={[
          ["Representative run", l.run ? <ExtLink href={ncbiSra(l.run)}>{l.run}</ExtLink> : null],
          ["Contig", l.contig],
          ["k-mer abundance of contig", fmtNum(l.ka, 1)],
          ["Runs carrying this sequence", fmtInt(l.n_runs)],
          ["BioSamples", fmtInt(l.n_biosamples)],
          ["BioProjects", fmtInt(l.n_bioprojects)],
        ]} />
        <p className="rp-fine mt-4 mb-0"
          title="Logan sequences are deduplicated: the same protein can be assembled from contigs in many runs. The representative contig is the one named in the PETadex FASTA header.">
          One protein, possibly assembled in many runs; the representative contig is the one in the FASTA header.
        </p>
      </div>
      {(l.biosample || annotation) && (
        <div>
          <h3 className="rp-h3 mb-4">Representative BioSample</h3>
          <Fields rows={[
            ["BioSample", l.biosample ? <ExtLink href={ncbiBiosample(l.biosample)}>{l.biosample}</ExtLink> : null],
            ["BioProject", l.bioproject ? <ExtLink href={ncbiBioproject(l.bioproject)}>{l.bioproject}</ExtLink> : null],
            ["Organism (as submitted)", l.biosample_organism],
            ["Environment category", a.profile ? `${a.profile.replace(/_/g, " ")}${a.profile_evidence ? ` (${a.profile_evidence})` : ""}` : null],
            ["Isolation source", a.isolation_source],
            ["Broad-scale environment", a.env_broad_scale],
            ["Environmental medium", a.env_medium],
            ["Host", a.host],
            ["Country", a.country],
            ["Stated coordinates", coords],
            ["Collection year", a.collection_year],
            ["Stated temperature", a.temperature_c != null ? `${fmtNum(a.temperature_c, 1)} °C` : null],
            ["Stated pH", fmtNum(a.ph, 1)],
          ]} />
          <p className="rp-fine mt-4 mb-0"
            title="The BioSample with the highest contig k-mer abundance for this sequence. Fields are as stated in the BioSample record; coordinates are the stated latitude/longitude only.">
            The BioSample with the highest k-mer abundance; fields as submitted.
          </p>
        </div>
      )}
      </div>
      <div className="flex flex-col gap-8 lg:min-h-0">
      {l.profile_hist && Object.keys(l.profile_hist).length > 0 && (
        <div className="shrink-0">
          <h3 className="rp-h3 mb-4">Environment categories across its BioSamples</h3>
          <HistogramBars hist={l.profile_hist} unit="distinct BioSamples with an environment category" />
          <div className="mt-6" />
          <Fields cols={3} rows={[
            ["Measured temperature (median)", l.meas_temp_c != null ? `${fmtNum(l.meas_temp_c, 1)} °C` : null],
            ["Measured pH (median)", fmtNum(l.meas_ph, 1)],
            ["Most common category", categoryWithShare(l.profile_hist, l.profile_dominant, l.profile_dominant_share, fmtPct)],
          ]} />
        </div>
      )}
      <SampleList id={rec.id} />
      </div>
    </div>
  )
}

export default function SequenceOriginPanel({ rec, annotation }) {
  if (!rec) return null
  return (
    <Card
      className="lg:h-full lg:flex lg:flex-col lg:min-h-0"
      title="Origin"
      note={rec.src === "LG"
        ? "Assembled from public sequencing runs (Logan)."
        : rec.src === "PL" ? "Curated plastic-degrading enzyme (Plasticome)." : "Protein from NCBI nr."}
    >
      <div className="lg:flex-1 lg:min-h-0">
        {rec.src === "LG" ? <LoganOrigin rec={rec} annotation={annotation} /> : <ProteinOrigin rec={rec} />}
      </div>
    </Card>
  )
}
