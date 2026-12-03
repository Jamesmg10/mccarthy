/* My Research: projects contain areas, and areas gather bookmarks as resources.
   Pure functions return a new document; nothing here touches the bookmarks themselves. */
(function (root) {
  'use strict';
  const C = root.HiveMindCore;
  const KEY = 'mccarthy-research-v1';
  const limits = Object.freeze({ projects: 100, areas: 50, resources: 500, name: 100, goal: 500 });
  const empty = () => ({ version: 1, projects: [] });
  const clone = value => JSON.parse(JSON.stringify(value));

  function text(value, max, label, required) {
    const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (required && !clean) throw new Error(`Enter a ${label}.`);
    if (clean.length > max) throw new Error(`The ${label} must be ${max} characters or fewer.`);
    return clean;
  }
  function issue(doc) {
    if (!doc || typeof doc !== 'object' || doc.version !== 1 || !Array.isArray(doc.projects) || doc.projects.length > limits.projects) return 'Unsupported research data.';
    for (const p of doc.projects) {
      if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.areas) || p.areas.length > limits.areas) return 'Unsupported project data.';
      for (const a of p.areas) {
        if (!a || typeof a.id !== 'string' || typeof a.name !== 'string' || !Array.isArray(a.resources) || a.resources.length > limits.resources) return 'Unsupported area data.';
        if (a.resources.some(r => !r || typeof r.recordId !== 'string' || typeof r.archived !== 'boolean')) return 'Unsupported resource data.';
      }
    }
    return '';
  }
  function read(storage) {
    const raw = storage.getItem(KEY);
    if (raw === null) return { doc: empty(), raw };
    let doc;
    try { doc = JSON.parse(raw); } catch { throw new Error('Your saved research could not be read. It has not been replaced.'); }
    const problem = issue(doc);
    if (problem) throw new Error(`${problem} It has not been replaced.`);
    return { doc, raw };
  }
  function write(storage, doc) {
    storage.setItem(KEY, JSON.stringify(doc));
    root.HiveMindAccount?.queueSync();
  }

  const stamp = options => options.now || new Date().toISOString();
  const newId = options => options.id || root.crypto.randomUUID();
  const sameName = (list, name) => list.some(item => item.name.toLowerCase() === name.toLowerCase());
  function locate(doc, projectId, areaId) {
    const project = doc.projects.find(p => p.id === projectId);
    if (!project) throw new Error('That project no longer exists.');
    const area = areaId === undefined ? null : project.areas.find(a => a.id === areaId);
    if (areaId !== undefined && !area) throw new Error('That area no longer exists.');
    return { project, area };
  }

  function addProject(doc, { name, goal = '' }, options = {}) {
    const next = clone(doc), clean = text(name, limits.name, 'project name', true), id = newId(options), now = stamp(options);
    if (next.projects.length >= limits.projects) throw new Error(`You can have up to ${limits.projects} projects.`);
    if (sameName(next.projects, clean)) throw new Error('You already have a project with that name.');
    next.projects.push({ id, name: clean, goal: text(goal, limits.goal, 'goal'), createdAt: now, updatedAt: now, areas: [] });
    return { doc: next, id };
  }
  function addArea(doc, projectId, name, options = {}) {
    const next = clone(doc), { project } = locate(next, projectId), clean = text(name, limits.name, 'area name', true), id = newId(options), now = stamp(options);
    if (project.areas.length >= limits.areas) throw new Error(`A project can have up to ${limits.areas} areas.`);
    if (sameName(project.areas, clean)) throw new Error('This project already has an area with that name.');
    project.areas.push({ id, name: clean, createdAt: now, updatedAt: now, resources: [] });
    project.updatedAt = now;
    return { doc: next, id };
  }
  function addResources(doc, projectId, areaId, recordIds, options = {}) {
    const next = clone(doc), { area } = locate(next, projectId, areaId), now = stamp(options);
    let added = 0;
    for (const recordId of recordIds) {
      if (area.resources.some(r => r.recordId === recordId)) continue;
      if (area.resources.length >= limits.resources) throw new Error(`An area can hold up to ${limits.resources} resources.`);
      area.resources.push({ recordId, addedAt: now, updatedAt: now, archived: false }); added++;
    }
    area.updatedAt = now;
    return { doc: next, added };
  }
  const touch = (area, ids, change, now) => {
    for (const r of area.resources) if (ids.includes(r.recordId)) { change(r); r.updatedAt = now; }
    area.updatedAt = now;
  };
  function setArchived(doc, projectId, areaId, recordIds, archived, options = {}) {
    const next = clone(doc), { area } = locate(next, projectId, areaId);
    touch(area, recordIds, r => { r.archived = !!archived; }, stamp(options));
    return next;
  }
  function removeResources(doc, projectId, areaId, recordIds) {
    const next = clone(doc), { area } = locate(next, projectId, areaId);
    area.resources = area.resources.filter(r => !recordIds.includes(r.recordId));
    return next;
  }
  function deleteArea(doc, projectId, areaId) {
    const next = clone(doc), { project } = locate(next, projectId, areaId);
    project.areas = project.areas.filter(a => a.id !== areaId);
    return next;
  }
  function deleteProject(doc, projectId) {
    const next = clone(doc); locate(next, projectId);
    next.projects = next.projects.filter(p => p.id !== projectId);
    return next;
  }

  function placements(doc, recordId) {
    const found = [];
    for (const project of doc.projects) for (const area of project.areas) {
      const resource = area.resources.find(r => r.recordId === recordId);
      if (resource) found.push({ project, area, archived: resource.archived });
    }
    return found;
  }
  function counts(doc) {
    const total = { projects: doc.projects.length, areas: 0, resources: 0, archived: 0 };
    for (const p of doc.projects) for (const a of p.areas) {
      total.areas++;
      for (const r of a.resources) { if (r.archived) total.archived++; else total.resources++; }
    }
    return total;
  }

  /** Bookmarks that probably belong in an area, using only words you wrote. */
  function suggest(records, project, area) {
    const taken = new Set(area.resources.map(r => r.recordId));
    const pool = records.filter(r => !taken.has(r.id));
    return C.wordMatches(`${area.name} ${area.name} ${project.name} ${project.goal || ''}`, pool).map(({ record, evidence }) => ({
      record, reason: `Word match: ${evidence.map(e => `${e.field} contains ${e.terms.join(', ')}`).join('; ')}.`
    }));
  }

  /** Union by id; for the same id the later edit wins, ties go to the local copy. */
  const later = (server, local) => (String(local.updatedAt || '') >= String(server.updatedAt || '') ? local : server);
  function mergeBy(server, local, keyOf, combine) {
    const result = server.map(item => clone(item)), index = new Map(result.map((item, i) => [keyOf(item), i]));
    for (const item of local) {
      const key = keyOf(item);
      if (!index.has(key)) { index.set(key, result.length); result.push(clone(item)); }
      else { const i = index.get(key); result[i] = combine(result[i], item); }
    }
    return result;
  }
  function merge(server, local) {
    const s = server && !issue(server) ? server : empty(), l = local && !issue(local) ? local : empty();
    return { version: 1, projects: mergeBy(s.projects, l.projects, p => p.id, (a, b) => ({ ...clone(later(a, b)),
      areas: mergeBy(a.areas, b.areas, x => x.id, (c, d) => ({ ...clone(later(c, d)),
        resources: mergeBy(c.resources, d.resources, x => x.recordId, (e, f) => clone(later(e, f))) })) })) };
  }

  root.HiveMindResearch = Object.freeze({ KEY, limits, empty, issue, read, write, addProject, addArea, addResources,
    setArchived, removeResources, deleteArea, deleteProject, placements, counts, suggest, merge });
})(globalThis);
