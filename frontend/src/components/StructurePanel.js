import React from "react";
import ProteinViewer from "./protein/ProteinViewer";
import AnnotatedProteinViewer from "./protein/AnnotatedProteinViewer";
import { annotationRecordForAccession } from "./protein/annotation-reference/annotations";

// bare: for pages that title the section themselves (the sequence page) — no inner heading, the tip as a plain line.
export default function StructurePanel({ accession, bare = false, height = "500px" }) {
  const record = annotationRecordForAccession(accession)
  const tip = `Drag to rotate the structure; scroll to zoom.${record ? " Hover or click highlighted residues to read annotation notes." : ""}`

  return (
    <div>
      <div className={bare ? 'rounded-lg border border-border overflow-hidden' : 'rounded-2xl border-border overflow-hidden bg-surface-overlay'}>
        {!bare && <div  className='p-4 bg-surface-raised border-b-border-strong'>
          <h3 className='text-lg m-0 text-muted-foreground font-semibold'>
            3D Structure Viewer
          </h3>
        </div>}

        {record ? (
          <div className='p-4 bg-secondary/20'>
            <AnnotatedProteinViewer
              accession={accession}
              record={record}
              height={height}
              showControls={true}
              variant="embedded"
            />
          </div>
        ) : (
          <div className='w-full bg-secondary' style={{ height }}>
            <ProteinViewer
              accession={accession}
              width="100%"
              height={height}
              showControls={true}
              enableMeasurement={true}
              enableSelection={true}
            />
          </div>
        )}
      </div>

      {bare ? <p className='rp-fine mt-3 mb-0'>{tip}</p> : <div className='mt-6 p-4 bg-blue-300 rounded-lg border-l-info border-l-4'>
        <p className='m-0 text-sm text-primary dark:text-secondary'>
          <strong>Tip:</strong> Click and drag to rotate the structure. Scroll to zoom in/out.
          {record ? " Hover or click highlighted residues to read annotation notes." : ""}
        </p>
      </div>}
    </div>
  );
}
