/** Window event the console sends while a permission request is waiting (detail: { pending }). */
export const APPROVAL_EVENT = "bakshi:approval";

/**
 * Window event the HUD bridge sends when the Windows approval dialog was answered
 * (detail: { challengeId, approved }). Display/flow only: the server still accepts
 * a write only with its own trusted stamp.
 */
export const WRITE_RESOLVED_EVENT = "bakshi:write-resolved";

export function handlePcPlanEscape(
  event: Pick<KeyboardEvent, "key" | "repeat" | "altKey" | "ctrlKey" | "metaKey" | "preventDefault">,
  stop: () => void,
) {
  if (event.key !== "Escape" || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  stop();
}

/** Whether the voice models are in memory (detail: { loading, failed, ready }); false also while the voice program is not running. */
export const VOICE_LOAD_EVENT = "bakshi:voice-load";

/** The orb was pressed, not dragged: open or close the menu around it. */
export const ORB_TAP_EVENT = "bakshi:orb-tap";

/** Study mode began: the lesson opens beside the orb. */
export const STUDY_START_EVENT = "bakshi:study-start";

/** Put words into the message box for the owner to send or change (detail: { text }). */
export const DRAFT_EVENT = "bakshi:draft";

/** Show a PDF Bakshi made (detail: { id }). */
export const OPEN_PDF_EVENT = "bakshi:open-pdf";
