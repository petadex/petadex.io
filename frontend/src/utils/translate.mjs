// src/utils/translate.mjs
//
// DNA -> protein for the sequence search. The search runs DIAMOND blastp, so a pasted nucleotide sequence is
// translated in the browser and its protein is what gets submitted: the backend, the Lambda and the result cache
// never see DNA.
//
// Cache rule (do not break): the search cache key is the submitted sequence with header, whitespace, "*" and "-"
// removed and upper-cased (backend/src/lib/sequenceValidation.js cleanSequenceForKey). So
//   - a protein paste must never be detected as DNA (it would be translated and miss its cached result), and
//   - a coding sequence must translate to exactly the protein, so it shares that protein's cached result.
// translate.test.mjs checks both against the backend's own key function.
//
// Pure functions, no DOM. .mjs so `node --test` can run the tests without a build.

/** Characters that may appear in DNA/RNA (IUPAC, U for RNA). */
const IUPAC_NT = "ACGTURYKMSWBDHVN"
const NT_RE = new RegExp(`^[${IUPAC_NT}]*$`)

/** DNA calls need this much text, and this share of it in A/C/G/T/U/N (ambiguity codes excluded: they are amino-acid letters too). */
export const MIN_NT = 30
export const NT_SHARE = 0.9
/** Longest DNA we translate (a pasted genome is a job for blastx/tblastn). */
export const MAX_NT = 100000
/** Search limits, as in backend/src/lib/sequenceValidation.js. */
export const MIN_AA = 10
export const MAX_AA = 10000
/** Reading frames shorter than this are not offered as alternatives. */
export const LIST_MIN_AA = 30
/** Below this, a query is searchable but weak. */
export const SHORT_AA = 50

// Standard genetic code (NCBI table 1; table 11 translates identically), codons in TCAG order.
const BASES = "TCAG"
const AAS = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG"
const CODON = {}
for (let i = 0; i < 64; i++) CODON[BASES[i >> 4] + BASES[(i >> 2) & 3] + BASES[i & 3]] = AAS[i]

const EXPAND = {
  A: "A", C: "C", G: "G", T: "T",
  R: "AG", Y: "CT", K: "GT", M: "AC", S: "CG", W: "AT",
  B: "CGT", D: "AGT", H: "ACT", V: "ACG", N: "ACGT",
}
const COMPLEMENT = {
  A: "T", C: "G", G: "C", T: "A",
  R: "Y", Y: "R", K: "M", M: "K", S: "S", W: "W",
  B: "V", V: "B", D: "H", H: "D", N: "N",
}

/** One codon; an ambiguous codon is resolved when every reading gives the same residue, else X. */
function codonAa(c) {
  const hit = CODON[c]
  if (hit) return hit
  let out = null
  for (const a of EXPAND[c[0]]) for (const b of EXPAND[c[1]]) for (const d of EXPAND[c[2]]) {
    const aa = CODON[a + b + d]
    if (out === null) out = aa
    else if (out !== aa) return "X"
  }
  return out
}

/** Split a FASTA paste into header lines and the body text (everything else, joined). */
function splitFasta(text) {
  const lines = String(text || "").split(/\r?\n|\r/)
  const headers = lines.filter(l => l.trim().startsWith(">"))
  const body = lines.filter(l => !l.trim().startsWith(">")).join("")
  return { headers, body }
}

/**
 * Is this paste DNA (or RNA)? Returns null for anything else, including every protein.
 * Otherwise { dna, length, records, gaps } with dna as upper-case A/C/G/T + IUPAC codes (U -> T), and digits,
 * whitespace and alignment gaps (- and .) removed.
 */
export function detectNucleotide(text) {
  const { headers, body } = splitFasta(text)
  const gapCount = (body.match(/[-.]/g) || []).length
  const letters = body.replace(/[\s\d\-.]/g, "").toUpperCase()
  if (letters.length < MIN_NT || !NT_RE.test(letters)) return null
  const plain = (letters.match(/[ACGTUN]/g) || []).length
  if (plain / letters.length < NT_SHARE) return null
  // Digits are only tolerated as GenBank/EMBL position numbers; a protein paste never gets this far.
  return { dna: letters.replace(/U/g, "T"), length: letters.length, records: headers.length, gaps: gapCount }
}

export function reverseComplement(dna) {
  let out = ""
  for (let i = dna.length - 1; i >= 0; i--) out += COMPLEMENT[dna[i]] || "N"
  return out
}

/** Translate whole codons from the first base; a trailing partial codon is dropped. */
export function translate(dna) {
  let out = ""
  for (let i = 0; i + 3 <= dna.length; i += 3) out += codonAa(dna.slice(i, i + 3))
  return out
}

/**
 * Open reading frames on both strands, longest first.
 * An ORF runs stop to stop (no start codon needed, so partial genes and contig fragments work). When the region
 * starts right after a stop codon, i.e. its true start must lie inside it, it is trimmed to its first ATG (M), so a
 * coding sequence with a 5' UTR gives exactly the protein. An ORF that runs to the start of the input is kept whole.
 * Coordinates are 1-based, inclusive, on the input (forward) strand; frame is +1..+3 / -1..-3.
 */
export function findOrfs(dna, { minAa = MIN_AA } = {}) {
  const L = dna.length
  const rc = reverseComplement(dna)
  const orfs = []
  for (const [strand, seq] of [[1, dna], [-1, rc]]) {
    for (let f = 0; f < 3; f++) {
      const prot = translate(seq.slice(f))
      let segStart = 0
      for (let i = 0; i <= prot.length; i++) {
        if (i < prot.length && prot[i] !== "*") continue
        let a = segStart
        if (segStart > 0) {
          const m = prot.indexOf("M", segStart)
          if (m !== -1 && m < i) a = m
        }
        const protein = prot.slice(a, i)
        if (protein.length >= minAa) {
          // Bases covered on `seq`, including the stop codon when there is one.
          const s = f + 3 * a
          const e = f + 3 * i + (i < prot.length ? 3 : 0)
          orfs.push({
            strand,
            frame: strand * (f + 1),
            ntStart: strand === 1 ? s + 1 : L - e + 1,
            ntEnd: strand === 1 ? e : L - s,
            protein,
            stopTerminated: i < prot.length,
          })
        }
        segStart = i + 1
      }
    }
  }
  // Longest first; ties: forward strand, then frame 1, 2, 3.
  const rank = o => (o.strand === 1 ? 0 : 3) + Math.abs(o.frame)
  return orfs.sort((x, y) => y.protein.length - x.protein.length || rank(x) - rank(y))
}

export const frameLabel = frame => (frame > 0 ? `+${frame}` : `${frame}`)

/**
 * Everything the search form needs about a paste. Returns null when it is not DNA (search it as protein, unchanged).
 * Otherwise { dna, length, orfs, error, warnings(orf) }.
 */
export function analyzeNucleotide(text) {
  const det = detectNucleotide(text)
  if (!det) return null
  const base = { ...det, orfs: [], error: null }
  if (det.records > 1) return { ...base, error: "Paste one sequence at a time: this has more than one FASTA record." }
  if (det.length > MAX_NT) {
    return { ...base, error: `That's ${det.length.toLocaleString("en-US")} nt; translation is limited to ${MAX_NT.toLocaleString("en-US")}. For whole contigs or genomes, use a translated search such as DIAMOND blastx or NCBI tblastn.` }
  }
  const orfs = findOrfs(det.dna)
  if (!orfs.length) return { ...base, error: `No reading frame in this DNA is ${MIN_AA} or more codons long, so there is no protein to search.` }
  if (orfs[0].protein.length > MAX_AA) return { ...base, orfs, error: `The translated protein is ${orfs[0].protein.length.toLocaleString("en-US")} residues; search allows at most ${MAX_AA.toLocaleString("en-US")}.` }
  // The longest ORF is always offered; alternatives only from LIST_MIN_AA up, at most 8 in all.
  const listed = [orfs[0], ...orfs.slice(1).filter(o => o.protein.length >= LIST_MIN_AA)].slice(0, 8)
  return { ...base, orfs: listed }
}

/** Warnings for the chosen ORF, as plain sentences. */
export function orfWarnings(analysis, orf) {
  const out = []
  const cover = (orf.protein.length * 3) / analysis.length
  if (cover < 0.5) {
    out.push(`This reading frame covers only ${Math.round(cover * 100)}% of your sequence. It may contain introns, frameshifts or more than one gene; for a eukaryotic gene, paste the coding sequence or mRNA.`)
  }
  const x = (orf.protein.match(/X/g) || []).length
  if (x / orf.protein.length > 0.1) out.push(`${Math.round((x / orf.protein.length) * 100)}% of the translated residues are unknown (X) because of ambiguous bases.`)
  if (orf.protein.length < SHORT_AA) out.push(`A ${orf.protein.length}-residue query is short; expect few or weak hits.`)
  if (analysis.gaps % 3 !== 0) out.push("The gap characters removed are not a multiple of 3, so the reading frame may have shifted.")
  return out
}

/** The FASTA actually submitted for a DNA paste: the user's header line, then the protein. */
export function proteinFasta(header, orf) {
  return `>${header || "query"}\n${orf.protein}`
}
