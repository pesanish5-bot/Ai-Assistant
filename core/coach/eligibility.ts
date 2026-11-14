export interface AgreementWindow {
  start: string;
  end: string;
}

export interface AccountabilityAgreement {
  id: string;
  title: string;
  cadence: "daily" | "weekday";
  windowLocal: AgreementWindow;
  status: "active" | "paused" | "done";
  lastSatisfiedAt?: string;
  streak: number;
  requiresQuietOff?: boolean;
}

export interface EligibilitySignals {
  now: Date;
  timeZone: string;
  quietModeEnabled: boolean;
  insideProfileQuietHours: boolean;
}

function localParts(now: Date, timeZone: string): { hhmm: string; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  const weekdayName = parts.find((part) => part.type === "weekday")?.value ?? "Mon";
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { hhmm: `${hour}:${minute}`.replace(".", ":"), weekday: map[weekdayName] ?? 1 };
}

function inWindow(hhmm: string, window: AgreementWindow): boolean {
  const { start, end } = window;
  if (start === end) return true;
  if (start < end) return hhmm >= start && hhmm < end;
  return hhmm >= start || hhmm < end;
}

function alreadySatisfiedToday(lastSatisfiedAt: string | undefined, now: Date, timeZone: string): boolean {
  if (!lastSatisfiedAt) return false;
  const satisfied = new Date(lastSatisfiedAt);
  if (Number.isNaN(satisfied.getTime())) return false;
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return dayFmt.format(satisfied) === dayFmt.format(now);
}

function localDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const value = (name: string) => Number(parts.find((part) => part.type === name)?.value);
  return Date.UTC(value("year"), value("month") - 1, value("day")) / 86_400_000;
}

/** One check-in per local day; a streak advances only on the next scheduled day. */
export function studyStreakOnCheckIn(
  agreement: AccountabilityAgreement,
  now: Date,
  timeZone: string,
): { alreadyLoggedToday: boolean; streak: number } {
  const previous = agreement.lastSatisfiedAt ? new Date(agreement.lastSatisfiedAt) : null;
  if (!previous || Number.isNaN(previous.getTime())) return { alreadyLoggedToday: false, streak: 1 };
  const today = localDay(now, timeZone);
  const lastDay = localDay(previous, timeZone);
  if (today === lastDay) return { alreadyLoggedToday: true, streak: agreement.streak };
  let expectedDay = today - 1;
  if (agreement.cadence === "weekday") {
    while ([0, 6].includes(new Date(expectedDay * 86_400_000).getUTCDay())) expectedDay--;
  }
  return { alreadyLoggedToday: false, streak: lastDay === expectedDay ? agreement.streak + 1 : 1 };
}

export type EligibilityReason =
  | "eligible"
  | "inactive"
  | "wrong_day"
  | "outside_window"
  | "quiet_mode"
  | "quiet_hours"
  | "already_satisfied";

export function evaluateAgreement(
  agreement: AccountabilityAgreement,
  signals: EligibilitySignals,
): { eligible: boolean; reason: EligibilityReason } {
  if (agreement.status !== "active") return { eligible: false, reason: "inactive" };
  const { hhmm, weekday } = localParts(signals.now, signals.timeZone);
  if (agreement.cadence === "weekday" && (weekday === 0 || weekday === 6)) {
    return { eligible: false, reason: "wrong_day" };
  }
  if (!inWindow(hhmm, agreement.windowLocal)) return { eligible: false, reason: "outside_window" };
  if (agreement.requiresQuietOff !== false && signals.quietModeEnabled) {
    return { eligible: false, reason: "quiet_mode" };
  }
  if (signals.insideProfileQuietHours) return { eligible: false, reason: "quiet_hours" };
  if (alreadySatisfiedToday(agreement.lastSatisfiedAt, signals.now, signals.timeZone)) {
    return { eligible: false, reason: "already_satisfied" };
  }
  return { eligible: true, reason: "eligible" };
}
