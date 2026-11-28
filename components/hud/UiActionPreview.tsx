import { isSafeUiActionPreview } from "./uiActionPreviewCheck";
import s from "./ScreenPreview.module.css";

/** Local display only: the one control Ultron found and what approval would do to it. Plain text. */
export default function UiActionPreview({ preview }: { preview: unknown }) {
  if (!isSafeUiActionPreview(preview)) return null;
  const role = preview.role.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return (
    <figure className={s.preview}>
      <dl className={s.text} aria-label={`Action in ${preview.app}`}>
        <dt>App</dt><dd>{preview.app}</dd>
        <dt>Control</dt><dd>{role} &ldquo;{preview.name || "(no name)"}&rdquo;</dd>
        <dt>Action</dt><dd>{preview.action === "click" ? "Click it once" : "Type into it once (it is empty)"}</dd>
        {preview.action === "type" && (<><dt>Text</dt><dd>{preview.text}</dd></>)}
      </dl>
      <figcaption className={s.caption}>
        Ultron acts on exactly this control, once, only if you click Yes in the Windows dialog. If the window changed,
        nothing happens.
      </figcaption>
    </figure>
  );
}
