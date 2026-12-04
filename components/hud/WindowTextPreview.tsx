import { isSafeWindowTextPreview } from "./windowTextPreviewCheck";
import s from "./ScreenPreview.module.css";

/** Local display only: the exact window text that approval would send. Plain text, never HTML. */
export default function WindowTextPreview({ preview }: { preview: unknown }) {
  if (!isSafeWindowTextPreview(preview)) return null;
  const time = new Date(preview.capturedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <figure className={s.preview}>
      <pre className={s.text} role="region" aria-label={`Text read from ${preview.app}`} tabIndex={0}>{preview.text}</pre>
      <figcaption className={s.caption}>
        This exact text from {preview.app} (read {time}) goes to Bakshi&apos;s cloud AI model only if you click Yes in
        the Windows dialog. Check it shows nothing private.
      </figcaption>
    </figure>
  );
}
