# Read-only browser (`browser.read`)

Bakshi can read the visible text of one https page on a site **you** allowlist,
using a locked-down browser. It cannot click, type, log in, download, upload,
run page scripts or submit anything. Every read asks for approval first.

## Set up

Copy `config/browser-allowlist.example.json` to
`<BAKSHI_DATA_DIR>\config\browser-allowlist.json` (normally
`D:\bakshi\data\config\browser-allowlist.json`) and edit the sites. With no file,
the tool is not offered to the brain at all.

```json
{ "sites": [ { "id": "wikipedia", "label": "Wikipedia", "domains": ["en.wikipedia.org", "*.wikimedia.org"] } ] }
```

`*.example.com` matches `example.com` and its subdomains. Include a site's
image/CDN domains if its pages need them; anything else is blocked. IP addresses,
`localhost` and malformed names are ignored.

Then ask, for example: "Read https://en.wikipedia.org/wiki/Pepper%27s_ghost and
summarize it."

## How it is contained

| Layer | Control |
| --- | --- |
| Bakshi | https only; URL host must belong to the chosen allowlisted site; no credentials in URLs, localhost or private IPs; the model chooses only a site id and URL; final address re-checked after redirects; text capped at 12,000 characters and labelled untrusted. |
| agent-browser 0.41.2 (Apache-2.0, pinned) | `--allowed-domains` blocks navigation, redirects, sub-resources, WebSocket/EventSource/beacon and WebRTC outside the site; deny-by-default action policy allows only launch/navigate/read text/url/title/wait/close; `--content-boundaries`; `--max-output`. |
| Session | A new random session with a temporary Chrome profile, closed after every read (also after failures). Your own Chrome/Brave profiles, cookies and logins are never used. Inherited `AGENT_BROWSER_*` settings are removed. The browser version check is off, so the tool contacts no extra sites. |

The allowlist is not an operating-system firewall (see agent-browser's security
notes). Keep allowlisted sites to ones you trust.

## Limits and next steps

- A read currently takes about 25–30 s, mostly browser start-up. Reusing one
  contained session per conversation is the planned speed-up.
- It uses the installed Google Chrome. Keep Chrome updated: agent-browser warned
  that Chrome 157 lacked 204 CVE fixes present in 158 at the time of testing.
- Clicking, forms and logins are intentionally not supported. A later write
  workflow must add per-action confirmation and verified completion.
- Windows x64 only for now (bundled native binary). Override with
  `BAKSHI_AGENT_BROWSER_PATH` (absolute path).
