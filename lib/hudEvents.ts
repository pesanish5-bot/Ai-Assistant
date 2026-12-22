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

/** The orb was pressed, not dragged: open or close the menu around it. */
export const ORB_TAP_EVENT = "bakshi:orb-tap";
