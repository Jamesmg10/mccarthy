# Prototype status

## Part 4b additions (accounts, AI, graph)

Implemented and covered by offline tests with a fake AI provider and in-memory storage:
accounts and per-user persistence, sample/bookmark/CSV/JSON import, one-link save with AI
drafts, signed-in AI search, the chat sidebar, and the force-directed graph with
AI-suggested links. Browser behavior was exercised manually against a local harness.

NOT yet verified: a live Netlify deploy, Netlify Blobs in production, real OpenAI output
quality, cost per user, and an independent reviewer session. The sections below describe
the earlier reviewer-code pilot, which is still present at `/api/search`.

### Hosted acceptance for 4b — NOT EXECUTED

1. Set `SESSION_SECRET` and `OPENAI_API_KEY` on Netlify and redeploy.
2. Sign up, load the sample library, and confirm all 36 sources appear.
3. Open the graph; confirm collection, shared-tag and AI-suggested links render and that Discover lists real items.
4. Search "memory and rest" and confirm sleep-related sources rank near the top.
5. Ask the chat sidebar a question; confirm citations open the right sources and an unrelated question is declined.
6. Save one real link with "Fill in the rest for me"; confirm the draft is editable and labeled AI-generated.
7. Log out, log back in (and again on another device); confirm every bookmark is still there.
8. Create a second account; confirm it sees none of the first account's data.
9. Record actual token usage and cost; adjust `AI_DAILY_TOKENS` and the similarity cutoffs.

# Part 4a prototype — OpenAI retrieval groundwork (original pilot)

## Implemented code versus verification

The four screens still use browser-local storage. The optional Search Results panel
calls a server-side OpenAI embeddings endpoint only after explicit consent and a
reviewer access code. The code defaults to `text-embedding-3-small` and ranks up to
20 saved records by cosine similarity. Evidence quotes the user's saved note and
project; no source page is fetched and no article summary is generated.

This branch is NOT deployed. Live API credentials, real model quality, host routing,
rate-limit enforcement and an independent reviewer flow are unverified.

## Important limits

- Saves persist only in the same browser/origin; a preview URL and production URL
  have different local libraries. No cross-device sync or durable server database.
- The reviewer code is a temporary paid-endpoint gate, NOT per-user authentication.
- Search sends the query, saved notes and project labels to OpenAI. Original URLs,
  IDs and full article content are not sent to the embedding provider.
- Up to 20 records; 2,000 characters per note; 200 per project; 500 per query;
  16,000 characters total; 64 KiB HTTP body. Larger libraries are rejected, not silently truncated.
- Results are candidate matches, not proof. The default 0.35 cutoff is uncalibrated.
- One batch per search, no embedding cache. Repeated searches re-embed the saved
  context; durable per-user storage and a versioned embedding index are later work.
- AI summaries, source ingestion, cited chatbot answers, registration and verified
  emails remain unimplemented. Do not mark the entire SAVE → UNDERSTAND → RETRIEVE
  journey complete based on this branch.

## Hosted acceptance tests — NOT EXECUTED

1. Open the actual deployment in a fresh browser without a developer account.
2. Save a permitted real research URL, exact why-saved note and project.
3. Verify unchanged note, correct link, successful reload and new-tab link behavior.
4. Try malformed URLs, storage errors and no-match searches; confirm honest messages.
5. With AI disabled or wrong reviewer code, verify no paid provider request occurs.
6. Enable AI after spending approval. Use the UX interview-coding query and at least
   two further paraphrases against a multi-item library; record ranks and relevance judgments.
7. Include unrelated queries; calibrate the cutoff using both relevant and irrelevant pairs.
8. Verify explanations cite real notes, not inferred article claims. No source text means no article summary.
9. Test 401, 403, 429, timeout and unavailable-provider paths; local search remains explicitly lexical.
10. Inspect network traffic/build output: no OpenAI secret in browser files, DOM or requests.
11. Verify Netlify's host-side rate limit, exact-origin policy, request sizes and token usage.
12. Run keyboard, mobile and independent human reviewer tests. Record URL, commit,
    timestamp, pass/fail evidence and costs. No assistance during the independent test.
