# Bakshi in your own browser

With a small extension Bakshi can do things in a page that is open in **your own** Brave, Edge or
Chrome, where you are signed in. For example, with WhatsApp Web open:

- "Open the first chat."
- "Open the chat called …" (say the name as it is written there)
- "Type see you at five in the message box." He writes it and sends nothing.
- "Send it." He shows a card with the person and the exact text, and sends only after your click.
- "Scroll down." "Click the … button."

It works in English, Hindi and Bengali.

> **Not tried yet:** this was built and tested with small pages made for the test, never with the real
> WhatsApp Web. WhatsApp can also change its page at any time. If something does not work, Bakshi
> says so; tell him or Claude what you said and what he answered.

## 1. Load the extension (once per browser)

**Brave**

1. Type `brave://extensions` in the address bar and press Enter.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the folder `browser-helper` inside the Bakshi folder you use
   every day (`D:\bakshi\Bakshi-Release\browser-helper`, once this is in a release).
4. Click the puzzle piece next to the address bar and pin **Bakshi Browser Helper**, so that its icon
   stays visible.

**Edge**: the same, with `edge://extensions`; the Developer mode switch is on the left.
**Chrome**: the same, with `chrome://extensions`.

After Bakshi is updated, press the round arrow on the extension's card on that page once.

## 2. Connect it (once per browser)

1. In Bakshi: **Menu**, **Browser**, **Connect my browser**. A code appears.
2. In the browser: click Bakshi's icon, type the code, press **Connect**. The code works once and for
   five minutes.

Bakshi's Browser panel now says "Brave: connected". If you start Bakshi or the browser later, they find
each other again in about half a minute.

## 3. Allow a site (once per site and browser)

1. Open the site, for example WhatsApp Web.
2. Click Bakshi's icon and press **Allow Bakshi on …**. The browser asks once more; press Allow.

Nothing is allowed at the start, and there is no "all sites" button on purpose.

## What you see while he works

- An orange frame and "Bakshi is working on this page" with a **Stop** button.
- "ON" on Bakshi's icon.
- "Stop" by voice and **Stop now** in the Browser panel end it too.

## When he needs your click

- **Always, every time**: sending, posting, saving, deleting, calling, accepting, changing settings, and
  every button he is not sure about. The card in Bakshi's window shows the site, the person or place
  and the exact text. If the page changes before your click, he presses nothing. Saying "yes" is not
  enough; it has to be a click. After two minutes without an answer he leaves it.
- **Once per site**: before he *reads* a page or chat to answer a question ("what did they write in this
  chat?"). A Windows box tells you that the text, with names and messages, goes to his AI model on the
  internet. You can take this back in the Browser panel with **Stop reading**.

Opening a chat by place or name is different: the names are compared on your PC and are not sent to
the AI model. If he does not understand your sentence by himself, the AI model gets your sentence, but
still not the names on the page.

## Take it away again

- **One site**: Menu, Browser, **Remove …**, or click Bakshi's icon on that site and press **Take back**.
- **The browser**: Menu, Browser, **Disconnect**. All its sites are forgotten too.
- **The extension**: on the extensions page press **Remove**.

## What he cannot do

- Bank and payment sites, payment pages, browser settings, other extensions, and addresses in your home
  network: never.
- Passwords, one-time codes and card numbers: he does not read, fill or press them. Signing in and
  buying are yours.
- "I am not a robot" checks: he stops and tells you.
- Private (incognito) windows.
- Things inside a frame of another site, such as an embedded player, and pages drawn as one picture.
- He sees only the first name that fits on the screen. A second chat with the same name far down the
  list is not noticed; the card before sending always shows who is open.
- He types only into an empty box and cannot attach files.
- Bakshi must run at `http://localhost:3000`, the normal address. With Bakshi set up only for the phone
  (Tailscale address) the extension does not find him.

## Good to know

- With a paid cloud voice, everything Bakshi says goes to that voice service, also a question like
  "More than one fits: … Which one?" with chat names in it. The voices on your PC send nothing.
- The log keeps only the site, the kind of action and whether it worked. The chat in Bakshi's window
  keeps what you said and what he answered, on your PC.

## If it does not work

| He says | Do this |
| --- | --- |
| "no browser is connected yet" | Steps 1 and 2. |
| "Your browser is not connected right now" | Open the browser, wait half a minute. Still nothing: press the round arrow on the extension's card. |
| "I don't see an open page there that you have allowed" | Open the site and do step 3. |
| "I can't find … there" | Say the name as it is written on the page. |
| "The page changed in that moment" | Say it again. |
