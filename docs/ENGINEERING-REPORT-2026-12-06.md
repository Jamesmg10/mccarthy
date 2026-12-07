# HiveMind: Engineering Report to the Executive Office

**From:** Engineering & Technology
**Date:** December 6, 2026
**Live site:** https://mccarthy-5re7.netlify.app
**Code:** github.com/Jamesmg10/mccarthy, branch `main`, latest commit `2b4152a`

## Bottom line

HiveMind now works as a real product for individual users. People can create an account, save bookmarks, search them by meaning, chat with an AI assistant about them, organize them into research projects and explore them in a knowledge graph. Everything is hosted on Netlify. Accounts and AI were tested against the live site. Independent user testing, cost measurement and the items under "Open issues" are not done.

## Why we made these changes

The professor's feedback said the prototype asked too much of the user, had no working AI in the demo, offered no sample content, and left the knowledge graph and PARA terms unexplained. Each point has a direct response.

| Feedback | What we did |
|---|---|
| Too much work to add data | Only a link is required. Signed-in users get AI to read the page and draft the title, note, tags and collection. Users can import browser bookmarks, CSV or JSON, paste a list, or load a 36-bookmark sample library. |
| No AI in the demo | Live AI search by meaning, a chat assistant, and link reading, using OpenAI through our server with a low-cost chat model. |
| Do a "kickass" knowledge graph | Rebuilt as an interactive graph with three kinds of links, a discovery panel and filters. |
| PARA sections were confusing | Replaced the menu with My Bookmarks, My Research and My Thoughts. My Research is now a guided project, area and resources flow. The old PARA pages are hidden. |
| Accounts that store bookmarks | Done, hosted on Netlify, described below. |

## What users see now

- **Get-started page** for first-time visitors: Log in, Create account, or Continue as guest. A user's feedback was that sign-up was hard to notice, so guests also see Create account and Log in buttons in the sidebar.
- **Search-first home screen** ("What are we looking for?"). Pasting a link there starts saving it.
- **Left sidebar** with the three sections and a **+ Add bookmark** button.
- **Ask HiveMind assistant.** Guests get a built-in guide that explains the product and points to the right page, with no login and no AI cost. Signed-in users get an AI chat that answers questions about HiveMind and about their own bookmarks, citing the bookmarks it used.
- **My Research:** create a project, add areas, gather suggested bookmarks as resources, archive and restore.
- **Knowledge graph:** links from collections, shared tags, and AI-suggested similarity, drawn in different styles. Each time a signed-in user adds a bookmark, AI finds related bookmarks and writes a one-sentence reason for each, shown on the bookmark page and in the graph.

## What was verified

| Check | Result |
|---|---|
| Automated tests | 87 pass. These use a fake AI provider and in-memory storage, so they test our logic, not OpenAI or Netlify. |
| Accounts, tested locally with real Netlify storage and on the live site | A user can sign up, save, log out, log in and find everything intact. A second user sees none of the first user's data. Stale writes and cross-site writes are rejected. |
| Live AI | Search found a note with no shared words with the query. Chat cited its source. The assistant explained the product, gave correct how-to steps, and said so when asked about features that do not exist. |
| Browser walkthroughs | Done by Engineering on desktop. |

These are Engineering results, not independent acceptance testing.

## How it is built

- Netlify hosts the site and three functions: sign-in, a per-user library, and AI.
- Per-user data is stored in Netlify Blobs. There is no separate database.
- Passwords are hashed. Sessions use a signed cookie that scripts cannot read. Link reading blocks private network addresses. The OpenAI key stays on the server. Each user has a daily AI allowance (200,000 tokens by default).
- The app guide is one file, `app-guide.json`, shared by the guest guide and the AI assistant.

## Open issues and risks

1. **OpenAI usage not yet matched to the dashboard.** Live AI calls succeeded, but the project dashboard we looked at showed no usage. The most likely cause is that the key in Netlify belongs to a different project. This needs a quick check of the API Keys page, and it affects which project's spend limit protects us.
2. **No cost data yet.** We have not measured cost per user. A project-level spend limit should be confirmed before wider sharing.
3. **Email verification is built but not yet switched on.** It activates once an email provider (Brevo or Resend) is configured in Netlify; until then new accounts work without it. **Password reset and account deletion are still missing.** The assistant tells users this honestly.
4. **Four throwaway test accounts** exist on the live site from our checks, and there is no delete function to remove them.
5. **A local settings file shows a secret value in a code editor.** If it was ever shared, it should be replaced.
6. **AI similarity threshold is a guess** (0.4) and has not been tested against real judgments.
7. **Not tested:** mobile layouts, a user-recorded session, and the older automated browser checks, which could not be run in our environment.
8. **Deleting a research project on one device can reappear** if another device with an older copy syncs later.

## Decisions and help needed

- **Product Design & Research:** run the 12-check independent review on the live site and report real observations.
- **Growth & Business:** re-record the demo around the new flow: sample library, paste a link, graph, chat, log out, log in, bookmarks still there.
- **Product & Program Management:** the written note needs a plain-language rewrite at 11pt that matches the demo and includes the graph and My Research, names who changed roles and when after the staffing change, and gives real examples of human overrides of AI. Examples from this work: Engineering tightened the chat prompt after it added a claim not in the user's note, and cut the PARA flow down because it asked too much of users.
- **Executive Office:** approve a spend limit for the OpenAI project that the Netlify key belongs to, and decide whether email verification and password reset are needed before the final submission.

## Evidence

Commits since the last report: `38313d2`, `4aeb57f`, `ad0690e`, `1dfb515`, `e38dcd5`, `e473317`, `2b4152a` (36 files changed, about 3,300 lines added). Setup steps and known limits are in `README.md`. The Netlify variables in use are `SESSION_SECRET` and `OPENAI_API_KEY`.
