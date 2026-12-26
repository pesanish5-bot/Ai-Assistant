// Shows the owner that someone asked for an invite. The alert itself comes empty; who it was is read from this website, with the owner's own sign-in.
self.addEventListener("push", event => event.waitUntil((async () => {
  let title = "Someone wants to try Bakshi", body = "Open your list to see who.";
  try {
    const response = await fetch("/api/admin", { cache: "no-store" });
    if (response.ok) {
      const waiting = (await response.json()).asks.filter(ask => !ask.invited);
      if (!waiting.length) { title = "Alerts are on"; body = "You get one like this when someone asks for an invite."; }
      else { title = `${waiting[0].name} wants to try Bakshi`; body = waiting.length === 1 ? "1 person is waiting." : `${waiting.length} people are waiting.`; }
    }
  } catch { /* Offline or signed out: the general words are enough. */ }
  await self.registration.showNotification(title, { body, tag: "ask", renotify: true });
})()));
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/admin"));
});
