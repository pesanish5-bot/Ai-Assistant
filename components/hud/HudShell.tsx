"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Calendar from "@/components/calendar/Calendar";
import type { CalendarView } from "@/lib/calendarDays";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { DRAFT_EVENT, OPEN_CODE_EVENT, ORB_TAP_EVENT, STUDY_START_EVENT } from "@/lib/hudEvents";
import BrowserView from "./BrowserView";
import CodeView, { hasCode } from "./CodeView";
import PdfView from "./PdfView";
import s from "./Hud.module.css";

/** The menu cells that bud out of the orb, clockwise from the upper left. */
const CELLS = [
  { id: "today", label: "Today", icon: "M12 7v5l3.2 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z" },
  { id: "voice", label: "Voice", icon: "M4 10.5v3M8 7v10M12 4v16M16 8v8M20 10.5v3" },
  { id: "brain", label: "Brain", icon: "M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM12 9.2V4M14.4 13.4l4.6 2.7M9.6 13.4 5 16.1M12 4h.01M19 16.1h.01M5 16.1h.01" },
  { id: "features", label: "Features", icon: "M13 3.5 5.5 13.5H11l-1 7 7.5-10H12z" },
  { id: "browser", label: "Browser", icon: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" },
  { id: "calendar", label: "Calendar", icon: "M5 6h14v13.5H5zM5 10h14M9 3.5V7M15 3.5V7M9 14.5l2 2 4-3.5" },
  { id: "checks", label: "Checks", icon: "M4.5 7l2 2 3.5-4M4.5 16l2 2 3.5-4M14 7.5h6M14 16.5h6" },
] as const;

async function loadDays(): Promise<CalendarView> {
  const response = await fetch("/api/study", { cache: "no-store", headers: deviceAuthHeaders() });
  if (!response.ok) throw new Error();
  return ((await response.json()) as { calendar: CalendarView }).calendar;
}

type View = "home" | "menu" | "chat" | (typeof CELLS)[number]["id"];

/**
 * Decides only what is on show. Every panel stays mounted, so polling, approvals
 * and voice events run exactly as they do when everything is visible.
 */
export default function HudShell({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("home");
  const toggle = useCallback((next: View) => setView((now) => (now === next ? "home" : next)), []);
  const showHome = useCallback(() => setView("home"), []);
  const showChat = useCallback(() => setView("chat"), []);
  const [wide, setWide] = useState(false);
  /** The Code button is only there for someone who has used the editor. */
  const [coder, setCoder] = useState(false);
  const showCode = useCallback(() => { setView("chat"); setCoder(true); }, []);
  const sheet = view !== "home" && view !== "menu" && view !== "chat" && view !== "calendar";
  const draft = (text: string) => { showChat(); window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: { text } })); };
  const ringOpen = view === "menu" || sheet;

  useEffect(() => {
    const onTap = () => setView((now) => (now === "home" ? "menu" : "home"));
    const onKey = (event: KeyboardEvent) => {
      // Escape first stops Bakshi speaking or closes a plan; only a free Escape closes the menu.
      if (event.key === "Escape" && !event.defaultPrevented) setView("home");
    };
    setCoder(hasCode());
    window.addEventListener(ORB_TAP_EVENT, onTap);
    window.addEventListener(STUDY_START_EVENT, showChat);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(ORB_TAP_EVENT, onTap);
      window.removeEventListener(STUDY_START_EVENT, showChat);
      window.removeEventListener("keydown", onKey);
    };
  }, [showChat]);

  // The chat opens at the newest message.
  useEffect(() => {
    if (view === "chat") document.querySelector(`.${s.messages}`)?.scrollTo(0, 1e6);
  }, [view]);

  return (
    <main className={s.shell} data-view={view} data-sheet={sheet || undefined} data-ring={ringOpen || undefined} data-wide={(view === "chat" && wide) || undefined}>
      {children}
      <BrowserView onOpen={showHome} />
      <PdfView onOpen={showChat} />
      <CodeView onOpen={showCode} onShow={draft} />
      {view === "calendar" && <Calendar load={loadDays} onPlan={() => draft("My exams are on these dates: ")} onStart={draft} canStart />}

      <nav className={s.ring} id="bakshi-menu" aria-label="Bakshi menu">
        {CELLS.map(({ id, label, icon }, i) => (
          <button
            key={id}
            type="button"
            className={s.cell}
            style={{ "--i": i } as CSSProperties}
            aria-expanded={view === id}
            aria-controls="bakshi-sheet"
            onClick={() => setView((now) => (now === id ? "menu" : id))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
            {label}
          </button>
        ))}
      </nav>

      <div className={s.corner}>
        {view === "chat" && coder && <button type="button" className={s.pill} onClick={() => window.dispatchEvent(new Event(OPEN_CODE_EVENT))}>Code</button>}
        {view === "chat" && (
          <button type="button" className={`${s.pill} ${s.wideButton}`} aria-pressed={wide} title="More room for the lesson, or for the open PDF" onClick={() => setWide(!wide)}>
            Wide
          </button>
        )}
        <button type="button" className={s.pill} aria-pressed={view === "chat"} onClick={() => toggle("chat")}>
          Chat
        </button>
        <button
          type="button"
          className={s.pill}
          aria-expanded={ringOpen}
          aria-controls="bakshi-menu"
          onClick={() => setView(ringOpen || view === "calendar" ? "home" : "menu")}
        >
          {ringOpen || view === "calendar" ? "Close" : "Menu"}
        </button>
      </div>
    </main>
  );
}
