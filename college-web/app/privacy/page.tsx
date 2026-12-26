export default function Page() {
  return (
    <main className="admin notice">
      <header><h1>What happens to your details</h1><a href="/welcome#invite">Back to the form</a></header>
      <section>
        <h2>When you ask for an invite</h2>
        <p>We keep your name, your WhatsApp number or email, what you study or work on, who told you about Bakshi, and the day you asked. We use them only to decide on your invite, to send it, and to know who has one.</p>
        <p>Only the person who runs this test sees them. They are on the server Bakshi rents in India (Microsoft Azure). We don&apos;t sell them or pass them on, and they are not sent to an AI. If we write to you on WhatsApp or by email, that company carries the message.</p>
        <p>To stop floods of requests, the server counts for one hour how many come from your internet address. That count is never saved.</p>
      </section>
      <section>
        <h2>When they are deleted</h2>
        <ul>
          <li>If we say no: at once.</li>
          <li>If you don&apos;t get or use an invite: after 30 days.</li>
          <li>If you join: together with your account, which you can delete yourself under Account.</li>
        </ul>
        <p>Safety copies are gone three days later. To have your details removed earlier, tell the person who told you about Bakshi, or answer the message with your invite.</p>
      </section>
      <section>
        <h2>When you use Bakshi</h2>
        <p>Your chats and files have their own notice. You read it before you make your account.</p>
      </section>
    </main>
  );
}
