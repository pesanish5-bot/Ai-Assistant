import type { PatchPermissionPreview } from "../../core/permissions";
import { parseDiffLines } from "./diffLines";
import s from "./DiffView.module.css";

/** Plain text only: source and diffs are untrusted, not HTML or instructions. */
export default function DiffView({ preview }: { preview: Readonly<PatchPermissionPreview> }) {
  return (
    <div className={s.preview}>
      <p className={s.heading}>
        <strong>{preview.project}/{preview.file}</strong>
        <span>{preview.changedLineCount} changed lines (added + removed)</span>
      </p>
      <pre className={s.diff} role="region" aria-label={`Proposed changes to ${preview.file}`} tabIndex={0}>
        <code>{parseDiffLines(preview.diff).map((line, index) => (
          <span key={index} className={s[line.kind]}>{line.text}{"\n"}</span>
        ))}</code>
      </pre>
    </div>
  );
}
