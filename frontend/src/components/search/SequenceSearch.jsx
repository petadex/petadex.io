/**
 * SequenceSearch Component – src/components/SequenceSearch.jsx
 *
 * Input form only. On submit navigates to /results?job={sessionId}
 * All polling and result rendering lives in pages/results.js.
 *
 * Note there is deliberately no "max results" control here. Result count is a
 * *view* concern, not a search parameter — every search runs to the fixed
 * SEARCH_RESULT_DEPTH and ResultsView subsets it. See components/search/
 * constants.js for why (a depth change used to force a full ~46 s re-search).
 */
import React, { useState, useEffect, useMemo } from "react"
import { navigate } from "gatsby"
import config from "../../config"
import ExampleCards from "./ExampleCards"
import SearchHistory from "./SearchHistory"
import { cleanSequence } from "../../utils/lib"
import { SEARCH_RESULT_DEPTH } from "./constants"
import { headerOf, rememberQueryTitle, rememberTranslation, forgetTranslation } from "../../utils/queryTitle"
import { analyzeNucleotide, orfWarnings, proteinFasta, frameLabel } from "../../utils/translate.mjs"

const EXAMPLE_SEQUENCES = {
  isPETase: `>IsPETase (WP_054022242.1)
MNFPRASRLMQAAVLGGLMAVSAAATAQTNPYARGPNPTAASLEASAGPFTVRSFTVSRPSGYGAGTVYYPTNAGGTVGAIAIVPGYTARQSSIKWWGPRLASHGFVVITIDTNSTLDQPSSRSSQQMAALRQVASLNGTSSSPIYGKVDTARMGVMGWSMGGGGSLISAANNPSLKAAAPQAPWDSSTNFSSVTVPTLIFACENDSIAPVNSSALPIYDSMSRNAKQFLEINGGSHSCANSGNSNQALIGKKGVAWMKRFMDNDTRYSTFACENPNSTRVSDFRTANCS`,
  // The ORF synthesised for IsPETase (gene_metadata "IsPETase"); it translates to exactly the protein above, so it
  // opens the same cached result.
  isPETaseDNA: `>IsPETase coding sequence
ATGAACTTCCCACGTGCTTCTAGACTAATGCAGGCTGCTGTGTTGGGCGGTTTGATGGCGGTGTCAGCAGCAGCCACAGCCCAGACTAATCCATACGCGAGAGGTCCGAACCCTACTGCCGCAAGCTTAGAGGCTTCTGCCGGGCCATTTACGGTCAGGTCGTTCACTGTTTCCAGGCCATCAGGGTACGGCGCAGGAACTGTATATTATCCGACCAACGCCGGTGGAACTGTCGGTGCAATAGCAATAGTCCCTGGTTATACTGCTAGACAAAGTTCAATTAAGTGGTGGGGCCCTCGTCTAGCTTCACACGGATTCGTGGTAATCACTATTGACACCAACTCTACACTTGACCAACCCTCATCCAGATCTTCTCAGCAAATGGCAGCTCTAAGACAGGTGGCCAGTCTAAACGGTACTTCTTCATCTCCGATCTATGGCAAGGTAGACACGGCGAGAATGGGTGTGATGGGTTGGTCCATGGGCGGAGGAGGATCCTTAATCTCCGCTGCTAACAACCCGTCCTTGAAGGCAGCTGCTCCACAAGCTCCCTGGGATTCTTCCACCAATTTTAGTTCGGTCACTGTCCCTACATTGATATTTGCTTGCGAGAACGACTCAATTGCACCGGTAAATTCAAGTGCTTTGCCTATCTATGACAGTATGAGTAGGAATGCGAAGCAATTTCTAGAGATTAATGGCGGAAGTCACTCTTGTGCCAATTCCGGAAACAGTAACCAGGCTCTAATAGGTAAGAAAGGTGTCGCCTGGATGAAGAGATTCATGGACAACGATACACGTTACAGCACGTTCGCGTGCGAGAATCCTAACTCAACGAGAGTATCAGACTTTAGGACCGCTAACTGCTCG`,
}

const fmt = n => n.toLocaleString("en-US")
const linkBtn = "text-accent hover:text-accent-hover hover:underline underline-offset-2 bg-transparent border-none p-0 cursor-pointer text-sm font-medium"

/** Shown under the text box when the paste is DNA: which protein will be searched, and a way out. */
function DnaPanel({ nt, orf, idx, onPick, onProtein }) {
  const outBtn = <button type="button" onClick={onProtein} className={linkBtn}>Treat as protein instead</button>
  const orfText = o => `frame ${frameLabel(o.frame)} · nt ${fmt(o.ntStart)}–${fmt(o.ntEnd)} · ${fmt(o.protein.length)} aa`
  return (
    <div className="rounded-lg border border-border bg-secondary/40 px-4 py-3 text-sm text-secondary-foreground space-y-2" aria-live="polite">
      {nt.error ? (
        <>
          <p className="m-0"><span className="font-semibold text-foreground">Looks like DNA</span> ({fmt(nt.length)} nt). {nt.error}</p>
          <p className="m-0">{outBtn}</p>
        </>
      ) : (
        <>
          <p className="m-0">
            <span className="font-semibold text-foreground">Looks like DNA</span> ({fmt(nt.length)} nt). It will be translated, and the
            protein from its {idx === 0 ? "longest" : "chosen"} reading frame searched:
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {nt.orfs.length > 1 ? (
              <>
                <label htmlFor="dna-orf" className="sr-only">Reading frame to search</label>
                <select id="dna-orf" value={idx} onChange={e => onPick(Number(e.target.value))}
                  className="rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground">
                  {nt.orfs.map((o, i) => <option key={`${o.frame}-${o.ntStart}`} value={i}>{orfText(o)}{i === 0 ? " (longest)" : ""}</option>)}
                </select>
              </>
            ) : <span className="text-foreground">{orfText(orf)}</span>}
            {outBtn}
          </div>
          <details>
            <summary className="cursor-pointer text-muted-foreground">
              <span className="font-mono">{orf.protein.slice(0, 24)}{orf.protein.length > 24 ? "…" : ""}</span> show the protein
            </summary>
            <p className="font-mono text-xs break-all mt-1 mb-0 text-foreground">{orf.protein}</p>
          </details>
          {orfWarnings(nt, orf).map(w => <p key={w} className="m-0 text-warning">⚠ {w}</p>)}
        </>
      )}
    </div>
  )
}

// initialSequence: FASTA to start with (e.g. the sequence page's "Search similar sequences" popout).
// embedded: the form alone, without example searches, example loaders or search history.
const SequenceSearch = ({ initialSequence = "", embedded = false } = {}) => {
  const [sequence, setSequence] = useState(initialSequence)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  // DNA handling. Both choices are tied to the DNA they were made for, so a new paste starts fresh.
  const [proteinFor, setProteinFor] = useState(null) // "treat as protein" override
  const [pick, setPick] = useState({ dna: null, idx: 0 }) // chosen reading frame
  const nt = useMemo(() => analyzeNucleotide(sequence), [sequence])
  const asProtein = Boolean(nt) && proteinFor === nt.dna
  const dnaMode = Boolean(nt) && !asProtein
  const orfIdx = dnaMode && pick.dna === nt.dna ? pick.idx : 0
  const orf = dnaMode && !nt.error ? nt.orfs[orfIdx] : null

  // Allow deep-links to pre-fill the form (e.g. the corpus sequence page's
  // "Search this sequence" action passes ?prefill=<FASTA>). We populate the
  // textarea but do NOT auto-submit — the user reviews and clicks Search.
  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const prefill = params.get("prefill") || params.get("seq")
    if (prefill) {
      setSequence(prefill.startsWith(">") ? prefill : `>query\n${prefill}`)
    }
  }, [])

  const searchApiUrl = process.env.GATSBY_SEARCH_API_URL || config.apiUrl

  const submitSearch = async () => {
    if (dnaMode && !orf) {
      setError(nt.error)
      return
    }
    const clean = cleanSequence(sequence)
    if (!dnaMode && (!clean || clean.length < 10)) {
      setError(
        "Please enter a protein sequence (at least 10 amino acids) or a DNA sequence."
      )
      return
    }

    setError(null)
    setSubmitting(true)

    try {
      const response = await fetch(`${searchApiUrl}/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Constant depth, never a user choice: the caller's count no longer
        // selects how deep DIAMOND searches, only how deep the stored result is.
        // A protein paste is sent exactly as typed, as before, so it keeps its cache key. DNA is sent as the
        // translated protein under the user's header, so it shares that protein's cache key.
        body: JSON.stringify({
          sequence: dnaMode ? proteinFasta(headerOf(sequence), orf) : sequence,
          max_results: SEARCH_RESULT_DEPTH,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || `Server error ${response.status}`)
      }

      rememberQueryTitle(data.session_id, headerOf(sequence))
      if (dnaMode) {
        rememberTranslation(data.session_id, { ntLength: nt.length, frame: orf.frame, ntStart: orf.ntStart, ntEnd: orf.ntEnd })
      } else {
        forgetTranslation(data.session_id)
      }
      navigate(`/results?job=${data.session_id}`)
    } catch (err) {
      setError(err.message || "Failed to submit search. Please try again.")
      setSubmitting(false)
    }
  }

  const loadExample = name => {
    setSequence(EXAMPLE_SEQUENCES[name])
    setError(null)
  }

  const isSearchDisabled =
    submitting ||
    (dnaMode ? !orf : sequence.replace(/^>.*\n?/gm, "").trim().length < 10)

  return (
    <div className="w-full space-y-4">
      {!embedded && (
        <ExampleCards
          onSelectExample={sid => window.open(`/results?job=${sid}`, "_blank")}
          disabled={submitting}
        />
      )}

      {/* Textarea */}
      <div className="space-y-1.5">
        <textarea
          className={[
            "w-full min-h-[150px] resize-y",
            "font-mono text-sm text-foreground",
            "bg-background border border-input rounded-lg px-3 py-2.5",
            "placeholder:text-muted-foreground",
            "transition-colors duration-fast",
            "focus:outline-none focus:border-ring",
            submitting ? "opacity-60 cursor-not-allowed" : "",
          ].join(" ")}
          style={{
            boxShadow: "none",
          }}
          onFocus={e => {
            e.currentTarget.style.boxShadow = `0 0 0 3px oklch(from var(--ring) l c h / 0.2)`
            e.currentTarget.style.borderColor = "var(--ring)"
          }}
          onBlur={e => {
            e.currentTarget.style.boxShadow = "none"
            e.currentTarget.style.borderColor = "var(--input)"
          }}
          placeholder={">Header (optional)\nPaste a protein or DNA sequence…"}
          value={sequence}
          onChange={e => {
            const val = e.target.value
            // Ensure the textarea always has a header so Joi validation passes.
            // Use ">query\n" (not bare ">") so the header line is non-empty and
            // the sequence body stays on its own line.
            setSequence(val.startsWith(">") ? val : `>query\n${val}`)
            setError(null)
          }}
          disabled={submitting}
        />

        {/* Load example */}
        {!embedded && <p className="text-sm text-muted-foreground">
          Load example:{" "}
          <button
            onClick={() => loadExample("isPETase")}
            className="text-accent hover:text-accent-hover hover:underline underline-offset-2 bg-transparent border-none p-0 cursor-pointer text-sm font-medium transition-colors"
          >
            IsPETase
          </button>
          {" · "}
          <button
            onClick={() => loadExample("isPETaseDNA")}
            className="text-accent hover:text-accent-hover hover:underline underline-offset-2 bg-transparent border-none p-0 cursor-pointer text-sm font-medium transition-colors"
          >
            IsPETase (DNA)
          </button>
        </p>}

        {dnaMode && (
          <DnaPanel nt={nt} orf={orf} idx={orfIdx} onPick={i => setPick({ dna: nt.dna, idx: i })} onProtein={() => setProteinFor(nt.dna)} />
        )}
        {asProtein && (
          <p className="text-sm text-muted-foreground m-0">
            Searching as protein.{" "}
            <button type="button" onClick={() => setProteinFor(null)} className={linkBtn}>Translate it as DNA instead</button>
          </p>
        )}
      </div>

      {/* Submit */}
      <button
        onClick={submitSearch}
        disabled={isSearchDisabled}
        className={[
          "btn btn-primary min-w-[120px] justify-center",
          "disabled:opacity-50 disabled:cursor-not-allowed",
        ].join(" ")}
      >
        {submitting && (
          <span className="w-4 h-4 rounded-full border-2 border-accent-foreground/30 border-t-accent-foreground animate-spin" />
        )}
        {submitting ? "Submitting…" : dnaMode ? "Search translated protein" : "Search"}
      </button>

      {/* Error */}
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-sm"
        >
          {error}
        </div>
      )}

      {!embedded && (
        <SearchHistory
          onSelectSearch={sid => window.open(`/results?job=${sid}`, "_blank")}
          currentJobId={null}
          newSearchCount={0}
        />
      )}
    </div>
  )
}

export default SequenceSearch
