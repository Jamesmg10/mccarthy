/** Per-user saved library: GET and PUT /api/library, with optimistic revisions. */
import { defaultStore } from '../lib/store.mjs';
import { cleanLibrary, cleanResearch } from '../lib/library.mjs';
import { currentUserId, guard, json, readJson, sameOrigin, secretConfigured } from '../lib/session.mjs';

const MAX_BODY = 4 * 1024 * 1024;
const view = doc => ({ revision: doc?.revision || 0, records: doc?.records || [], research: doc?.research || { version: 1, projects: [] }, updatedAt: doc?.updatedAt || null });

export function createHandler({ env = process.env, store = defaultStore(), now = () => new Date() } = {}) {
  return guard(async function handler(request) {
    if (!secretConfigured(env)) return json(503, { error: 'Accounts are not configured on this site.' });
    const userId = currentUserId(request, env);
    if (!userId) return json(401, { error: 'Log in to use your saved library.' });
    const key = `library/${userId}`;
    if (request.method === 'GET') return json(200, view((await store.read(key))?.data));
    if (request.method !== 'PUT') return json(405, { error: 'GET or PUT required.' });
    if (!sameOrigin(request, env)) return json(403, { error: 'Origin not allowed.' });
    let body, records, research;
    try { body = await readJson(request, MAX_BODY); records = cleanLibrary(body.records); research = body.research === undefined ? undefined : cleanResearch(body.research); }
    catch (error) { return json(error.status || 400, { error: error.message }); }
    const existing = await store.read(key);
    const current = existing?.data?.revision || 0;
    if (!Number.isInteger(body.baseRevision) || body.baseRevision !== current) {
      return json(409, { error: 'Your library changed elsewhere.', library: view(existing?.data) });
    }
    // A client that does not send research (older tabs) must not erase it.
    const next = { revision: current + 1, records, research: research ?? existing?.data?.research ?? { version: 1, projects: [] }, updatedAt: now().toISOString() };
    const saved = await store.write(key, next, existing ? { etag: existing.etag } : { isNew: true });
    if (!saved) return json(409, { error: 'Your library changed elsewhere.', library: view((await store.read(key))?.data) });
    return json(200, view(next));
  });
}
export default createHandler();
export const config = { path: '/api/library' };
