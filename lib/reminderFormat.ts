function two(n: number): string {
  return n.toString().padStart(2, "0");
}

/** "4:05" or "1:02:09"; never negative. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** "18:30" today, "Tomorrow 07:00", otherwise "Wed 09:15", in local time. */
export function when(at: Date, now: Date): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  if (at.toDateString() === now.toDateString()) return time;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (at.toDateString() === tomorrow.toDateString()) return `Tomorrow ${time}`;
  return `${new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(at)} ${time}`;
}
