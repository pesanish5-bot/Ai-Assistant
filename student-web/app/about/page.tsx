export default function AboutPage() {
  return (
    <main className="tutor">
      <header className="tutor-header">
        <h1>About Bakshi tutor</h1>
      </header>
      <div className="thread">
        <p>Bakshi is an AI tutor, not a person. It can make mistakes, so check important answers with your teacher.</p>
        <p>
          We don't save your messages or photos: they go to our AI provider (Anthropic) to get an answer.
          We keep a daily count of the messages you send. We keep a reply you report or feedback you send for 30 days.
        </p>
        <p>
          If something feels wrong, press “Report a problem” or talk to a trusted adult.
          In an emergency call 112. Contact: [owner to fill].
        </p>
        <p>This pilot follows India's DPDP Act, and a parent or guardian must agree before a student can use it.</p>
      </div>
    </main>
  );
}
