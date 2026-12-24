import { isSafeScreenPreview } from "./screenPreviewCheck";
import s from "./ScreenPreview.module.css";

/** Local display only. Approval and image sharing remain the server's responsibility. */
export default function ScreenPreview({ preview }: { preview: unknown }) {
  if (!isSafeScreenPreview(preview)) return null;
  const time = new Date(preview.capturedAt).toLocaleTimeString("en-GB", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  return (
    <figure className={s.preview}>
      <img
        className={s.image}
        src={preview.imageDataUrl}
        alt={preview.watch ? "The window Bakshi will see" : "Screenshot that will be sent"}
        width={preview.width}
        height={preview.height}
        draggable={false}
        referrerPolicy="no-referrer"
      />
      <figcaption className={s.caption}>
        {preview.watch
          ? `The window as it was at ${time}. Pictures of this window, and no other, go to Google Gemini until you stop him, only if you approve in the Windows dialog. Choose nothing private.`
          : `This exact image (${preview.width}×${preview.height}, taken ${time}) goes to Google Gemini only if you approve in the Windows dialog. Check it shows nothing private.`}
      </figcaption>
    </figure>
  );
}
