// Run: cd frontend && npm run test:unit   (node --test, no build needed)
//
// The cache rule in translate.mjs is checked with the backend's own key function, so a change on either side that
// would make a previously searched sequence miss its cached result fails here.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  analyzeNucleotide, detectNucleotide, findOrfs, orfWarnings, proteinFasta, reverseComplement, translate, MAX_NT,
} from "./translate.mjs"
import { cleanSequenceForKey } from "../../../backend/src/lib/sequenceValidation.js"

// IsPETase (WP_054022242.1) and the coding sequence synthesised for it (gene_metadata "IsPETase", S. cerevisiae ORF).
const PROTEIN = "MNFPRASRLMQAAVLGGLMAVSAAATAQTNPYARGPNPTAASLEASAGPFTVRSFTVSRPSGYGAGTVYYPTNAGGTVGAIAIVPGYTARQSSIKWWGPRLASHGFVVITIDTNSTLDQPSSRSSQQMAALRQVASLNGTSSSPIYGKVDTARMGVMGWSMGGGGSLISAANNPSLKAAAPQAPWDSSTNFSSVTVPTLIFACENDSIAPVNSSALPIYDSMSRNAKQFLEINGGSHSCANSGNSNQALIGKKGVAWMKRFMDNDTRYSTFACENPNSTRVSDFRTANCS"
const CDS = "ATGAACTTCCCACGTGCTTCTAGACTAATGCAGGCTGCTGTGTTGGGCGGTTTGATGGCGGTGTCAGCAGCAGCCACAGCCCAGACTAATCCATACGCGAGAGGTCCGAACCCTACTGCCGCAAGCTTAGAGGCTTCTGCCGGGCCATTTACGGTCAGGTCGTTCACTGTTTCCAGGCCATCAGGGTACGGCGCAGGAACTGTATATTATCCGACCAACGCCGGTGGAACTGTCGGTGCAATAGCAATAGTCCCTGGTTATACTGCTAGACAAAGTTCAATTAAGTGGTGGGGCCCTCGTCTAGCTTCACACGGATTCGTGGTAATCACTATTGACACCAACTCTACACTTGACCAACCCTCATCCAGATCTTCTCAGCAAATGGCAGCTCTAAGACAGGTGGCCAGTCTAAACGGTACTTCTTCATCTCCGATCTATGGCAAGGTAGACACGGCGAGAATGGGTGTGATGGGTTGGTCCATGGGCGGAGGAGGATCCTTAATCTCCGCTGCTAACAACCCGTCCTTGAAGGCAGCTGCTCCACAAGCTCCCTGGGATTCTTCCACCAATTTTAGTTCGGTCACTGTCCCTACATTGATATTTGCTTGCGAGAACGACTCAATTGCACCGGTAAATTCAAGTGCTTTGCCTATCTATGACAGTATGAGTAGGAATGCGAAGCAATTTCTAGAGATTAATGGCGGAAGTCACTCTTGTGCCAATTCCGGAAACAGTAACCAGGCTCTAATAGGTAAGAAAGGTGTCGCCTGGATGAAGAGATTCATGGACAACGATACACGTTACAGCACGTTCGCGTGCGAGAATCCTAACTCAACGAGAGTATCAGACTTTAGGACCGCTAACTGCTCG"

const best = text => analyzeNucleotide(text).orfs[0]
const key = fasta => cleanSequenceForKey(fasta)

// ── Cache: previously searched sequences keep their key ──────────────────────

test("a protein paste is never treated as DNA, so it is submitted unchanged", () => {
  for (const p of [
    `>IsPETase (WP_054022242.1)\n${PROTEIN}`,
    `>query\n${PROTEIN}`,
    PROTEIN.toLowerCase(),
    PROTEIN.match(/.{1,60}/g).join("\n"),
    `>query\n${PROTEIN}*`,
    "GATTACAGATTACA", // DNA-looking, but under 30 letters: a peptide
    "AAGGTTCCAAGGTTCCAAGGTTCCAAGGTTCCQ".slice(0, 29),
  ]) assert.equal(analyzeNucleotide(p), null, p.slice(0, 40))
})

test("ambiguity-code-rich proteins are not DNA (only A/C/G/T/U/N count toward the 90%)", () => {
  assert.equal(detectNucleotide("ACGTRYKMSWBDHVACGTRYKMSWBDHVACGTRYKMSWBDHV"), null)
})

test("the coding sequence translates to exactly the protein, sharing its cache key", () => {
  const orf = best(`>my gene\n${CDS}`)
  assert.equal(orf.protein, PROTEIN)
  assert.deepEqual([orf.frame, orf.ntStart, orf.ntEnd], [1, 1, CDS.length])
  assert.equal(key(proteinFasta("my gene", orf)), key(`>IsPETase (WP_054022242.1)\n${PROTEIN}`))
})

test("the same protein from every DNA spelling: reverse strand, RNA, lowercase, wrapped, GenBank-numbered", () => {
  const genbank = CDS.toLowerCase().match(/.{1,60}/g)
    .map((line, i) => `${String(i * 60 + 1).padStart(9)} ${line.match(/.{1,10}/g).join(" ")}`).join("\n")
  for (const [name, text] of [
    ["reverse complement", reverseComplement(CDS)],
    ["RNA", CDS.replace(/T/g, "U")],
    ["lowercase", CDS.toLowerCase()],
    ["wrapped", CDS.match(/.{1,70}/g).join("\r\n")],
    ["GenBank", genbank],
    ["with stop codon", `${CDS}TAA`],
    ["trailing partial codon", `${CDS}GC`],
  ]) assert.equal(best(text).protein, PROTEIN, name)
  assert.equal(best(reverseComplement(CDS)).frame, -1)
})

test("a 5' UTR ending in a stop codon is trimmed to the first ATG", () => {
  assert.equal(best(`GGTTAACCATAAGGGCCC${CDS}`).protein, PROTEIN)
})

test("with no stop upstream the frame is kept whole (it may be a partial gene)", () => {
  assert.equal(best(`GGGCCC${CDS}`).protein, `GP${PROTEIN}`)
})

// ── Translation ─────────────────────────────────────────────────────────────

test("ambiguous codons: resolved when every reading agrees, else X", () => {
  assert.equal(translate("GCNGGNNNNTTR"), "AGXL")
  assert.equal(translate("TRA"), "*") // TAA and TGA are both stops
  assert.equal(translate("TAY"), "Y")
})

test("an internal stop cuts the frame and warns about low coverage", () => {
  // Stops at codons 100 and 200: the longest piece is about a third of the gene.
  const broken = CDS.slice(0, 300) + "TAA" + CDS.slice(303, 600) + "TAA" + CDS.slice(603)
  const a = analyzeNucleotide(broken)
  assert.ok(a.orfs[0].protein.length < PROTEIN.length)
  assert.match(orfWarnings(a, a.orfs[0]).join(" "), /covers only/)
})

test("ORF coordinates on the reverse strand map back onto the input", () => {
  const input = `CCCCCC${reverseComplement(CDS)}GGG`
  const orf = best(input)
  assert.equal(orf.frame < 0, true)
  // No stops in the flanks, so the frame runs into them; the coordinates still translate back to the protein.
  const region = reverseComplement(input.slice(orf.ntStart - 1, orf.ntEnd))
  assert.equal(translate(region), orf.protein)
  assert.ok(region.includes(CDS))
  // With a stop on each side, the coordinates are exactly the CDS (+ its stop).
  const bounded = `CCCTTA${reverseComplement(CDS)}TTAGGG`
  const o2 = best(bounded)
  assert.equal(o2.protein, PROTEIN)
  assert.equal(reverseComplement(bounded.slice(o2.ntStart - 1, o2.ntEnd)), `${CDS}TAA`)
})

test("several genes: alternatives are listed, longest first", () => {
  const a = analyzeNucleotide(CDS + "TAA" + CDS.slice(0, 240) + "TAA")
  assert.equal(a.orfs[0].protein, PROTEIN)
  assert.ok(a.orfs.length > 1)
})

// ── Refusals ────────────────────────────────────────────────────────────────

test("more than one FASTA record is refused", () => {
  assert.match(analyzeNucleotide(`>a\n${CDS}\n>b\n${CDS}`).error, /one sequence at a time/)
})

test("too long is refused", () => {
  assert.match(analyzeNucleotide("ACGT".repeat(MAX_NT / 4 + 1)).error, /limited to/)
})

test("no reading frame long enough is refused", () => {
  // CTAG repeats have a stop every four codons in all six frames.
  assert.match(analyzeNucleotide("CTAG".repeat(10)).error, /No reading frame/)
  assert.equal(findOrfs("CTAG".repeat(10)).length, 0)
})

test("alignment gaps are removed, and an off-frame gap count warns", () => {
  const a = analyzeNucleotide(CDS.slice(0, 30) + "--" + CDS.slice(30))
  assert.equal(a.orfs[0].protein, PROTEIN)
  assert.match(orfWarnings(a, a.orfs[0]).join(" "), /multiple of 3/)
})
