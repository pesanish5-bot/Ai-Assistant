"use client";

import { useEffect, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { OPEN_CODE_EVENT, OPEN_PDF_EVENT } from "@/lib/hudEvents";
import s from "./Hud.module.css";

interface OpenPdf { url: string; name: string }

/** Fetched, not linked: a phone has to send its own key along. */
export async function loadPdf(id: string): Promise<OpenPdf> {
  const response = await fetch(`/api/study/pdf?id=${id}`, { cache: "no-store", headers: deviceAuthHeaders() });
  if (!response.ok) throw new Error("This PDF is not here any more.");
  const name = /filename\*=UTF-8''([^;]+)/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
  return { url: URL.createObjectURL(await response.blob()), name: name ? decodeURIComponent(name) : "Bakshi.pdf" };
}

/** A PDF Bakshi made, beside the conversation, so the lesson goes on while it is open. */
export default function PdfView({ onOpen }: { onOpen: () => void }) {
  const [pdf, setPdf] = useState<OpenPdf | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const open = (event: Event) => {
      const { id } = (event as CustomEvent<{ id: string }>).detail;
      setProblem("");
      onOpen();
      loadPdf(id).then(setPdf, () => { setPdf(null); setProblem("This PDF is not here any more."); });
    };
    // Both stand in the same place.
    const close = () => { setPdf(null); setProblem(""); };
    window.addEventListener(OPEN_PDF_EVENT, open);
    window.addEventListener(OPEN_CODE_EVENT, close);
    return () => { window.removeEventListener(OPEN_PDF_EVENT, open); window.removeEventListener(OPEN_CODE_EVENT, close); };
  }, [onOpen]);

  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);

  if (!pdf && !problem) return null;
  return (
    <section className={s.pdfView} aria-label="Your PDF">
      <header>
        <strong>{pdf?.name.replace(/\.pdf$/, "") ?? "PDF"}</strong>
        {pdf && <a className={s.smallBtn} href={pdf.url} download={pdf.name}>Download</a>}
        <button type="button" className={s.smallBtn} onClick={() => { setPdf(null); setProblem(""); }}>Close</button>
      </header>
      {problem ? <p role="status">{problem}</p> : <iframe src={`${pdf!.url}#navpanes=0&view=FitH`} title={pdf!.name} />}
    </section>
  );
}
