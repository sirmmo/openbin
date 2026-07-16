# openb.in

An **open, anonymous pastebin**. The front end is **static, hosted on GitHub
Pages**. Every paste is a **commit to a public git repo**, and pastes are read
straight from GitHub's raw CDN — so a paste is public, versioned, forkable git
history, the same way you'd share a Gist. There is no database and no account.

## Two moving parts (plus a store repo)

```
GitHub Pages (site/)  ── the whole front, static
  index.html   create form + Turnstile  ─POST─►  broker
  404.html     viewer: reads /<id> from the URL, fetches the paste
               JSON from the store repo's raw CDN, renders it
        │ create
        ▼
Worker (worker/)  ── the only dynamic piece; the "commit broker"
  verify Turnstile · rate-limit (salted IP hash) · commit via GitHub App
        │ git commit
        ▼
Store repo (public)  ──raw.githubusercontent.com──►  reads (client-side fetch)
```

**Why a broker at all?** A static site can't safely hold a write credential, so
an anonymous write to the repo has to be brokered by something that can. The
broker is deliberately tiny: no HTML, no read path, just commit.

**Why a separate store repo?** GitHub Pages allows only ~10 builds/hour, and
every commit to the Pages branch triggers a build. Keeping pastes in their own
repo means paste commits never rebuild the site — unlimited pastes, front stays
100% on Pages.

## Anonymity guarantee

openb.in is built so that **stored data cannot be tied to a person**.

**A stored paste contains only:** the content, a language hint, and a creation
timestamp.

**Never stored:** no accounts, names, or emails (there's no login); no IP
addresses (the request IP is used only transiently for the bot check and rate
limiting, as a _salted, rotating hash_, then discarded); no cookies; no author
on the git commit — commits carry the service's bot identity only.

Permanent pastes live in append-only public git, so **treat them as public and
permanent** (v1 has no expiry).

## Deploy

### 1. Store repo

Create a **public** repo for the pastes, e.g. `openbin-store/pastes`, ideally
under a **dedicated org/bot account** — not your personal account.

### 2. GitHub App (the write credential)

Create a GitHub App with **Contents: Read & write** on the store repo, install
it, and note the **App ID** + **Installation ID**. Download its private key and
convert to PKCS8:

```
openssl pkcs8 -topk8 -nocrypt -in your-app.private-key.pem -out app.pk8.pem
```

### 3. Broker (Cloudflare Worker) — `worker/`

```
cd worker
wrangler kv namespace create RL        # put the id in wrangler.jsonc
wrangler secret put TURNSTILE_SECRET
wrangler secret put RL_SALT            # any long random string
wrangler secret put GH_PRIVATE_KEY     # paste the PKCS8 PEM
# set GH_APP_ID, GH_INSTALLATION_ID, GH_STORE_REPO, ALLOWED_ORIGIN in wrangler.jsonc
npm install && npm run deploy
```

`ALLOWED_ORIGIN` must be your Pages origin (e.g. `https://openb.in`) for CORS.

### 4. Front (GitHub Pages) — `site/`

Edit `site/config.js` with your broker URL, store raw base, and Turnstile site
key. Then publish `site/` with GitHub Pages (Pages → Deploy from branch, or a
Pages Action). Point your custom domain at it.

For local dev of the broker: copy `worker/.dev.vars.example` to `.dev.vars` and
`npm run dev`.

## Moderation & abuse

A public auto-commit endpoint attracts spam, malware, leaked secrets, and
takedown requests. Before running publicly: keep the store repo under a
dedicated account; enable GitHub **secret scanning** + **push protection** on
it; keep a takedown path (removing a permanent paste means rewriting git
history); tune limits in `worker/wrangler.jsonc` and `worker/src/ratelimit.ts`.

## Notes

- Clean URLs (`/<id>`) rely on the Pages **404.html** trick, so a paste page is
  served with an HTTP 404 status. If you prefer a 200, switch the viewer to a
  `/?id=` or `/#id` scheme.
- `?raw` on a paste URL renders just the content.

## License

MIT — see [LICENSE](LICENSE).
