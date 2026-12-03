/** Server-side validation for a user's saved library. Unknown fields are dropped. */
export const LIMITS = Object.freeze({ records: 1000, title: 240, note: 2000, project: 200, url: 2000, summary: 1500, tags: 8, tag: 40, nested: 12000 });

const text = (value, max, field) => {
  if (typeof value !== 'string' || value.length > max) throw new Error(`${field} must be text of at most ${max} characters.`);
  return value;
};
function safeUrl(value) {
  try { const url = new URL(text(value, LIMITS.url, 'URL')); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; }
  catch { return null; }
}
export function cleanRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Invalid record.');
  const id = text(record.id, 100, 'id');
  if (!id) throw new Error('Each record needs an id.');
  const url = safeUrl(record.url);
  if (!url) throw new Error('Each record needs a valid http(s) URL.');
  const note = text(record.whySaved, LIMITS.note, 'Note');
  if (!note.trim()) throw new Error('Each record needs a note.');
  const clean = { id, url, title: text(record.title, LIMITS.title, 'Title'), whySaved: note,
    project: record.project === undefined ? '' : text(record.project, LIMITS.project, 'Project'),
    createdAt: text(record.createdAt ?? '', 40, 'Date') };
  if (record.updatedAt !== undefined) clean.updatedAt = text(record.updatedAt, 40, 'Date');
  if (record.secondMind !== undefined) {
    if (!record.secondMind || typeof record.secondMind !== 'object' || Array.isArray(record.secondMind) ||
        JSON.stringify(record.secondMind).length > LIMITS.nested) throw new Error('Invalid Second Mind data.');
    clean.secondMind = record.secondMind;
  }
  if (record.tags !== undefined) {
    if (!Array.isArray(record.tags) || record.tags.length > LIMITS.tags) throw new Error('Invalid tags.');
    clean.tags = record.tags.map(tag => text(tag, LIMITS.tag, 'Tag'));
  }
  if (record.ai !== undefined) {
    const ai = record.ai;
    if (!ai || typeof ai !== 'object' || !Array.isArray(ai.tags) || ai.tags.length > LIMITS.tags) throw new Error('Invalid AI data.');
    clean.ai = { summary: text(ai.summary ?? '', LIMITS.summary, 'Summary'),
      tags: ai.tags.map(tag => text(tag, LIMITS.tag, 'Tag')), model: text(ai.model ?? '', 80, 'Model'),
      generatedAt: text(ai.generatedAt ?? '', 40, 'Date') };
  }
  return clean;
}
export function cleanLibrary(records) {
  if (!Array.isArray(records) || records.length > LIMITS.records) throw new Error(`A library holds at most ${LIMITS.records} sources.`);
  const ids = new Set();
  return records.map(record => {
    const clean = cleanRecord(record);
    if (ids.has(clean.id)) throw new Error('Duplicate source id.');
    ids.add(clean.id); return clean;
  });
}
