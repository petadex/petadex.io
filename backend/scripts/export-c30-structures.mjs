/**
 * Convert the predicted 30 %-cluster representative structures into a web-serving copy.
 *
 * Source (folding output, left untouched):
 *   s3://petadex/petadex-c30-structures/{RUN}/structures/{petadex_id}.cif     (~180 KB each, text mmCIF)
 * Destination (what the sequence page fetches, directly from S3 — no API hop):
 *   s3://petadex/site/structures/c30/{RUN}/{petadex_id}.bcif                  (~16 KB each)
 *     Content-Type: application/octet-stream, Content-Encoding: gzip, Cache-Control: immutable (1 y)
 *
 * Each file is the catalytic core only (residue 1 = core_start of the representative); pLDDT sits in
 * B_iso_or_equiv. BinaryCIF keeps every category of the source, so nothing is lost in the conversion, and
 * each file is round-tripped (parsed back, atom count + first/last coordinates compared) before upload.
 *
 * The path is dated and never overwritten in place: a new folding run gets a new RUN, so objects can be
 * cached forever. The key is the c30 cluster id, which is the representative's petadex_id.
 *
 * Mol* is a frontend dependency (kept out of the Lambda bundle), so it is loaded from frontend/node_modules:
 * run `npm --prefix frontend ci` first.
 *
 * Usage (from backend/):
 *   node scripts/export-c30-structures.mjs --ids ids.txt            only these petadex_ids (one per line)
 *   node scripts/export-c30-structures.mjs --limit 100              first N of the source listing
 *   node scripts/export-c30-structures.mjs                          everything
 * Options:
 *   --run 20261104        source/destination run folder (default 20261104)
 *   --concurrency 32      parallel conversions
 *   --skip-existing       skip ids whose destination already exists (resume a full run)
 *   --dry-run DIR         write .bcif.gz files to DIR instead of uploading
 */

import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  S3Client, GetObjectCommand, PutObjectCommand, HeadObjectCommand, ListObjectsV2Command,
} from '@aws-sdk/client-s3'

const here = dirname(fileURLToPath(import.meta.url))
const requireFrontend = createRequire(join(here, '../../frontend/package.json'))
const { CIF, getCifFieldType } = requireFrontend('molstar/lib/commonjs/mol-io/reader/cif.js')
const { CifWriter } = requireFrontend('molstar/lib/commonjs/mol-io/writer/cif.js')
const { classifyFloatArray, classifyIntArray } = requireFrontend('molstar/lib/commonjs/mol-io/common/binary-cif.js')

// ---- args -------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2)
const arg = (name, dflt) => {
  const i = argv.indexOf(`--${name}`)
  return i < 0 ? dflt : argv[i + 1]
}
const flag = name => argv.includes(`--${name}`)

const BUCKET = process.env.STRUCTURES_BUCKET || 'petadex'
const RUN = arg('run', '20261104')
const SRC_PREFIX = `petadex-c30-structures/${RUN}/structures/`
const DST_PREFIX = `site/structures/c30/${RUN}/`
const LIMIT = arg('limit') ? Number(arg('limit')) : Infinity
const IDS_FILE = arg('ids')
const CONCURRENCY = Number(arg('concurrency', 32))
const SKIP_EXISTING = flag('skip-existing')
const DRY_RUN_DIR = arg('dry-run')
const ID_RE = /^(PL|NR|LG)[1-9]\d{0,11}$/

const s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' })

// ---- conversion (same encoding as Mol*'s cli/cif2bcif, minus the file I/O) ----------------------------------
function classify(name, field) {
  const type = getCifFieldType(field)
  if (type['@type'] === 'str') {
    return { name, type: CifWriter.Field.Type.Str, value: field.str, valueKind: field.valueKind }
  }
  if (type['@type'] === 'float') {
    const encoder = classifyFloatArray(field.toFloatArray({ array: Float64Array }))
    return CifWriter.Field.float(name, field.float, { valueKind: field.valueKind, encoder, typedArray: Float64Array })
  }
  const encoder = classifyIntArray(field.toIntArray({ array: Int32Array }))
  return CifWriter.Field.int(name, field.int, { valueKind: field.valueKind, encoder, typedArray: Int32Array })
}

async function toBinaryCif(text) {
  const parsed = await CIF.parseText(text).run()
  if (parsed.isError) throw new Error(`parse: ${parsed.toString()}`)
  const encoder = CifWriter.createEncoder({
    binary: true, encoderName: 'petadex export-c30-structures (mol* cif2bcif)', binaryAutoClassifyEncoding: true,
  })
  for (const b of parsed.result.blocks) {
    encoder.startDataBlock(b.header)
    for (const c of b.categoryNames) {
      const cat = b.categories[c]
      const fields = cat.fieldNames.map(f => classify(f, cat.getField(f)))
      encoder.writeCategory({
        name: cat.name,
        instance: () => CifWriter.categoryInstance(fields, { data: cat, rowCount: cat.rowCount }),
      })
    }
  }
  return { bytes: encoder.getData(), source: parsed.result }
}

// Atom count, chain/residue span and first/last coordinates must survive the round trip.
function fingerprint(cif) {
  const a = cif.blocks[0].categories.atom_site
  if (!a) throw new Error('no atom_site category')
  const x = a.getField('Cartn_x'), y = a.getField('Cartn_y'), z = a.getField('Cartn_z')
  const b = a.getField('B_iso_or_equiv'), seq = a.getField('label_seq_id')
  const n = a.rowCount
  const at = i => [x.float(i), y.float(i), z.float(i), b.float(i), seq.int(i)].map(v => v.toFixed(3)).join(',')
  return `${n}|${at(0)}|${at(n - 1)}`
}

async function verify(bytes, source) {
  const back = await CIF.parseBinary(bytes).run()
  if (back.isError) throw new Error(`bcif re-parse: ${back.toString()}`)
  const want = fingerprint(source), got = fingerprint(back.result)
  if (want !== got) throw new Error(`round-trip mismatch: ${want} != ${got}`)
  return back.result.blocks[0].categories.atom_site.rowCount
}

// ---- S3 ------------------------------------------------------------------------------------------------------
async function listSourceIds() {
  const ids = []
  let ContinuationToken
  do {
    const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: SRC_PREFIX, ContinuationToken }))
    for (const o of r.Contents || []) {
      const m = /([^/]+)\.cif$/.exec(o.Key)
      if (m) ids.push(m[1])
      if (ids.length >= LIMIT) return ids
    }
    ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined
  } while (ContinuationToken)
  return ids
}

async function exists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }))
    return true
  } catch (e) {
    if (e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404) return false
    throw e
  }
}

async function processOne(id, stats) {
  const dstKey = `${DST_PREFIX}${id}.bcif`
  if (SKIP_EXISTING && !DRY_RUN_DIR && (await exists(dstKey))) { stats.skipped++; return }

  const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `${SRC_PREFIX}${id}.cif` }))
  const text = await r.Body.transformToString('utf8')
  const { bytes, source } = await toBinaryCif(text)
  const atoms = await verify(bytes, source)
  const gz = gzipSync(bytes, { level: 9 })

  stats.cifBytes += Buffer.byteLength(text)
  stats.bcifBytes += bytes.length
  stats.gzBytes += gz.length
  stats.atoms += atoms

  if (DRY_RUN_DIR) {
    writeFileSync(join(DRY_RUN_DIR, `${id}.bcif.gz`), gz)
  } else {
    await s3.send(new PutObjectCommand({
      Bucket: BUCKET,
      Key: dstKey,
      Body: gz,
      ContentType: 'application/octet-stream',
      ContentEncoding: 'gzip',
      CacheControl: 'public, max-age=31536000, immutable',
    }))
  }
  stats.done++
}

// ---- main ----------------------------------------------------------------------------------------------------
async function main() {
  let ids
  if (IDS_FILE) {
    ids = readFileSync(IDS_FILE, 'utf8').split(/\s+/).filter(Boolean)
    const bad = ids.filter(i => !ID_RE.test(i))
    if (bad.length) throw new Error(`not petadex_ids: ${bad.slice(0, 5).join(', ')}`)
    ids = ids.slice(0, LIMIT)
  } else {
    console.log(`Listing s3://${BUCKET}/${SRC_PREFIX} ...`)
    ids = await listSourceIds()
  }
  if (DRY_RUN_DIR) mkdirSync(DRY_RUN_DIR, { recursive: true })
  console.log(`${ids.length} structures -> ${DRY_RUN_DIR ? `${DRY_RUN_DIR} (dry run)` : `s3://${BUCKET}/${DST_PREFIX}`}`)

  const stats = { done: 0, skipped: 0, cifBytes: 0, bcifBytes: 0, gzBytes: 0, atoms: 0 }
  const failures = []
  const t0 = Date.now()
  let next = 0
  const tick = setInterval(() => {
    const n = stats.done + stats.skipped + failures.length
    const rate = n / ((Date.now() - t0) / 1000)
    console.log(`  ${n}/${ids.length}  ${rate.toFixed(1)}/s  eta ${Math.round((ids.length - n) / Math.max(rate, 0.01))}s  failed ${failures.length}`)
  }, 10000)

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, async () => {
    while (next < ids.length) {
      const id = ids[next++]
      try {
        await processOne(id, stats)
      } catch (e) {
        failures.push({ id, error: e.message })
      }
    }
  }))
  clearInterval(tick)

  const mb = v => (v / 1e6).toFixed(1)
  const secs = (Date.now() - t0) / 1000
  console.log(`\nConverted ${stats.done}, skipped ${stats.skipped}, failed ${failures.length} in ${secs.toFixed(1)}s`)
  if (stats.done) {
    console.log(`  cif ${mb(stats.cifBytes)} MB -> bcif ${mb(stats.bcifBytes)} MB -> gzip ${mb(stats.gzBytes)} MB` +
      `  (${(stats.cifBytes / stats.gzBytes).toFixed(1)}x, mean ${(stats.gzBytes / stats.done / 1e3).toFixed(1)} KB)`)
  }
  if (failures.length) {
    const path = `export-c30-failures-${RUN}.json`
    writeFileSync(path, JSON.stringify(failures, null, 2))
    console.log(`  failures written to ${path}; first: ${failures[0].id}: ${failures[0].error}`)
    process.exitCode = 1
  }
}

main().catch(err => {
  console.error('export-c30-structures failed:', err)
  process.exitCode = 1
})
