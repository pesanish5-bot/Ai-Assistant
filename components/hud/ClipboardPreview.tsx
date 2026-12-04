import { isSafeClipboardPreview } from "./clipboardPreviewCheck";
import s from "./ScreenPreview.module.css";

/** Preview, not permission. React renders the contents as text. */
export default function ClipboardPreview({ preview }: { preview: unknown }) {
  if (!isSafeClipboardPreview(preview)) return null;
  return (
    <figure className={s.preview}>
      <pre className={s.text} role="region" aria-label="Clipboard text that would be shared" tabIndex={0}>{preview.text}</pre>
      <figcaption className={s.caption}>
        {preview.truncated ? "Only the excerpt shown here will be shared. " : ""}
        This exact text goes to Bakshi&apos;s AI model only after approval. Review it for private information before
        clicking Yes in the Windows dialog.
      </figcaption>
    </figure>
  );
}
