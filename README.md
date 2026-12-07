# McCarthy — HiveMind research library

**Save a link, find it again by meaning, and see how your research connects.**
Part 4b work: low-effort capture, a knowledge graph, an AI chat sidebar and accounts.
Status: code and offline tests complete; not yet verified on a live Netlify deploy with a real OpenAI key.

## What you can do

- **Start instantly:** load a 36-source sample library, import browser bookmarks, a CSV,
  a JSON export or a pasted list of links. Download your library any time.
- **Save with one link:** when signed in, "Fill in the rest for me" reads the page and drafts
  a title, a note, tags, a short summary and a collection. You review and edit before saving.
  The note is optional; blank notes become "Saved from site on date".
- **Search by meaning:** signed-in users get AI search with no access code or consent form,
  merged with word matches.
- **Ask AI sidebar:** chat with your own saved sources. Answers cite sources as numbered chips
  and say so when your library does not contain the answer.
- **Knowledge graph:** a force-directed map with three kinds of links: saved collections,
  shared tags and AI-suggested similarity. Drag, zoom, search, filter by collection or date,
  and use the Discover panel for unexpected connections and possible gaps.
- **Guided research:** My Research → Projects walks you through creating a project, adding areas,
  gathering suggested bookmarks as resources, and archiving what you are done with. Research is
  stored with your account and syncs like bookmarks.
- **Get started page:** the bare web address opens a welcome page for anyone who is not signed in: Log in,
  Create account or Continue as guest, plus a four-step graphic (Save, Retrieve, Organize, Explore).
  Signed-in users go straight to search. Logging out returns here. Guests see Create account and Log in
  buttons at the bottom of the sidebar.
- **Product tour:** a brand-new account is asked once, "Would you like a tour?". The tour spotlights seven
  places (search, Add bookmark, My Bookmarks, My Research, My Thoughts, Ask AI, account) with Back, Next and
  Skip. Either answer is remembered on the account, so it is not offered again. Anyone can replay it from
  "Take a quick tour" in the sidebar or by asking the assistant.- **Ask HiveMind assistant:** explains what HiveMind is and how to use it, with buttons that open the
  right page. Guests get answers from a built-in guide (`app-guide.json`, no login or AI cost). Signed-in
  users get the AI chat, which uses the same guide plus their saved bookmarks. To change what the
  assistant knows about the app, edit `app-guide.json`.
- **Accounts:** sign up or log in with email and password. When an email provider is configured, new
  accounts must confirm their email with a single-use link (valid 24 hours) before they can log in;
  see "Email verification setup" below. Bookmarks are stored in Netlify Blobs,
  so they are still there after you log out and back in, on any device. Guest bookmarks are
  merged into the account at login.

## Run checks

Use Node.js 22 or newer.

```sh
npm install
npm run check
npm test
npm run build
```

`npm run build` only produces the static files in `dist/`. Accounts, AI and graph links need the
Netlify functions, so use `netlify dev` (Netlify CLI) or a deployed site. Opened as plain static files,
the app still works as a guest on this device.

## Netlify setup

1. Deploy this repository on Netlify (build settings are in `netlify.toml`).
2. Set these environment variables (see `.env.example`), then redeploy:
   - `SESSION_SECRET`: random string of 32+ characters that signs login cookies.
   - `OPENAI_API_KEY`: project key, server-side only.
   - Optional: `OPENAI_CHAT_MODEL` (default `gpt-4o-mini`), `AI_DAILY_TOKENS` (per user, default 200000),
     `OPENAI_EMBEDDING_MODEL`, `SEMANTIC_MIN_SCORE`, `AI_LINK_MIN_SCORE`.
3. Netlify Blobs needs no extra configuration on a deployed site.
4. Set a spend limit on the OpenAI project. The per-user daily allowance is a safeguard, not a billing cap.

## Email verification setup

Verification switches on by itself once `EMAIL_FROM` and one provider key are set. Until then, new
accounts are active immediately and no email is sent.

1. Pick a provider and create an API key:
   - **Brevo** (`BREVO_API_KEY`): works with one verified sender address, no domain needed. The simplest
     choice for a class project.
   - **Resend** (`RESEND_API_KEY`): needs a domain you control, otherwise it only delivers to the account owner.
2. In Netlify, set `EMAIL_FROM` (for example `HiveMind <you@example.com>`, and it must be the verified
   sender) and the provider key. Optionally set `SITE_URL` to the public address used in the links.
3. Redeploy, then sign up with a real address and confirm that the email arrives.
4. To turn verification off again, remove the keys or set `REQUIRE_EMAIL_VERIFICATION=false`.

Accounts created before verification existed keep working without confirming.

## How it works

| Piece | Where |
|---|---|
| Login, signup, logout | `netlify/functions/auth.mjs` (scrypt password hashes, signed HttpOnly cookie) |
| Saved library per user | `netlify/functions/library.mjs` (revision-checked writes in Netlify Blobs) |
| AI search, chat, link reading, graph links | `netlify/functions/ai.mjs` |
| Sync, login UI | `account.js` |
| Import and sample library | `import.js`, `sample-library.json` |
| Chat sidebar | `chat.js` |
| Graph | `knowledge-graph.js` |
| Original reviewer-code search (kept) | `netlify/functions/semantic-search.mjs` |

## Known limits

- No account deletion yet. Password reset works by email (needs the same email provider as verification). A reset does not sign out other browsers that are already logged in.
- AI summaries come from the first part of a page's text. Pages that block fetching fall back to
  the domain and your own note. The summary is labeled as AI-generated.
- AI-suggested links use an uncalibrated similarity cutoff. They are prompts to explore, not
  verified relationships.
- A library holds up to 1,000 sources; AI features use the 300 most recent.
- Two devices editing the same source at once: the later edit wins.
- Deleting a research project or area on one device can reappear if another device that still has it syncs afterwards.
- The older PARA pages (Inbox, Areas, Resources, Archives, Write a brief) are no longer in the menu but still open by direct link, and the Advanced notes on a bookmark still use them.

## Documentation

- [Prototype behavior and remaining tests](PROTOTYPE.md)
- [Hosting and OpenAI setup plan](docs/OPENAI-HOSTING-PLAN.md) (written for the original reviewer-code pilot)
- [Observed test evidence and limitations](docs/TEST-EVIDENCE.md)
- [Original October 24 proposal, preserved unchanged](docs/README-2026-10-24.md)

Google Drive remains the authoritative Agent Home. Repository work does not silently
update its LOG, shared decision statuses, or department records. Human deployment
ownership and wider scope decisions remain separate from this authorized code work.
