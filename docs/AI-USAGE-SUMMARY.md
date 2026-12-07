# How AI was used in HiveMind, and how that grew

Prepared December 6, 2026 by Engineering & Technology.

## Two kinds of AI use

1. **AI inside the product.** What users get from OpenAI models when they use HiveMind.
2. **AI used to build the product.** The assistants the team used to plan, design, code and write.

## 1. AI inside the product

| Stage | What users could do with AI |
|---|---|
| **Nov 17: pilot** | Search by meaning only. It was off by default and needed a separate access code and a consent checkbox. It handled at most 20 bookmarks per request. |
| **Nov 19–22: verified, not widened** | A person verified the OpenAI connection. The new knowledge graph and organizing features used no AI, and the app said so. |
| **Dec 3: AI for every signed-in user** | No code or checkbox. Search by meaning across up to 300 bookmarks, a chat assistant that answers from the user's own bookmarks with citations, AI that reads a pasted link and drafts the title, note, tags and collection, and AI-suggested links in the knowledge graph. |
| **Dec 3: corrections** | Search falls back to word matching if AI is unavailable. We tightened the chat after it added a claim that was not in the user's note. |
| **Dec 6: AI as a guide** | The assistant also explains HiveMind and points to the right page. Guests get a built-in guide with no AI call and no cost. |
| **Dec 6: connections on every add** | When a signed-in user adds a bookmark, AI compares it with the rest of the library, shows the closest matches on the bookmark's page with a one-sentence reason (labeled AI-generated), and those matches appear as dashed links in the knowledge graph. |

### What AI does today

| Feature | What the AI does | Needs login? |
|---|---|---|
| **Search by meaning** | Compares the question with the meaning of each bookmark's title, note, collection, tags and summary (OpenAI `text-embedding-3-small`). | Yes |
| **Chat about your bookmarks** | Answers from the most relevant bookmarks only (`gpt-4o-mini`), citing them. | Yes |
| **App guide** | Explains HiveMind and opens the right page. Guests get a built-in non-AI version. | AI version: yes |
| **Article summaries** | When a link is saved with "Fill in the rest for me", AI reads the start of the page (up to about 6,000 characters) and writes a short summary plus tags and a draft note. The summary is shown on the bookmark and in the knowledge graph's detail panel when the bookmark is selected. It is labeled AI-generated and can miss details. The graph displays the summary; it does not write it. | Yes |
| **Connections in the knowledge graph** | Each time a bookmark is added, AI finds its closest matches (similarity of at least 0.4, top 5), writes a grounded one-sentence reason for the top 3 using only the two bookmarks' notes and summaries, and the matches show as dashed graph links. Reasons are saved and discarded if either bookmark's text changes. Bulk imports get the similarity links when the graph opens, without written reasons. | Yes |
| **Suggested resources in research areas** | Suggests bookmarks for an area by word match, plus meaning when signed in. | Partly |

The chat model is `gpt-4o-mini` and search uses `text-embedding-3-small`.

**Safeguards that grew with it:** the key stays on the server, each user has a daily limit, chat is told to answer only from the user's sources, AI summaries are labeled, and every feature has a non-AI fallback.

**Not yet proven:** quality thresholds are guesses, cost per user is not measured, and OpenAI usage has not yet been matched to the dashboard.

## 2. AI used to build the product

*This part rests on the team's Part 4a note and on this work. The repository does not record the planning chats.*

- **Planning and coordination.** The team used a shared ChatGPT project with an Executive Office and department chats, with shared records in Google Drive. Humans carried tasks between chats.
- **Coding.** A coding assistant in VS Code wrote most of the code from team instructions. Engineering reviewed and merged it through pull requests with tests. Dec 3–6 (accounts, the graph, My Research, the new interface and the assistant) was built this way, in short steps directed by the product owner.
- **Design, scripts, copy and reports.** AI helped draft screens, test scripts, product wording and reports.

## Where people changed what the AI produced

- The demo script was redirected to lead with finding bookmarks by memory, and third-party product images were removed (Part 4a note).
- The team required honest labels, so AI summaries are marked and match explanations quote real notes.
- On Dec 3–6 the product owner sent the design in new directions: simpler menus, a brain logo, a left sidebar like a chat app, a guided My Research flow, an "Add bookmark" button, and a get-started page after a user could not find sign-up.
- The chat prompt was tightened after a live test showed it adding facts the user never saved.

## What it came to

AI went from one gated search pilot to an assistant that searches, answers, reads links and guides new users. Each widening came with tests, a fallback and a human decision about what to show. The team remains accountable for what shipped.
