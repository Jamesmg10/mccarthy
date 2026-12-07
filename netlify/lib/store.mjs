/** Small key-value contract over Netlify Blobs. Tests use createMemoryStore(). */
import { getStore } from '@netlify/blobs';

export function createBlobStore(name = 'hivemind') {
  const store = getStore({ name, consistency: 'strong' });
  return {
    async read(key) {
      const found = await store.getWithMetadata(key, { type: 'json' });
      return found ? { data: found.data, etag: found.etag } : null;
    },
    /** `etag` makes the write conditional; `isNew` fails if the key already exists. */
    async write(key, value, { etag, isNew } = {}) {
      const options = etag ? { onlyIfMatch: etag } : isNew ? { onlyIfNew: true } : {};
      const result = await store.setJSON(key, value, options);
      return result?.modified !== false;
    },
    async remove(key) { await store.delete(key); }
  };
}

export function createMemoryStore() {
  const map = new Map(); let counter = 0;
  return {
    async read(key) {
      const found = map.get(key);
      return found ? { data: structuredClone(found.data), etag: found.etag } : null;
    },
    async write(key, value, { etag, isNew } = {}) {
      const found = map.get(key);
      if (isNew && found) return false;
      if (etag && found?.etag !== etag) return false;
      map.set(key, { data: structuredClone(value), etag: `e${++counter}` });
      return true;
    },
    async remove(key) { map.delete(key); }
  };
}

/** Connects on each operation. Netlify gives every function invocation its own short-lived Blobs token, so a
    connection kept between invocations in a warm function eventually fails with "Token expired". It also means
    importing a function outside Netlify (tests) does not throw. */
export function defaultStore() {
  return {
    read: key => createBlobStore().read(key),
    write: (key, value, options) => createBlobStore().write(key, value, options),
    remove: key => createBlobStore().remove(key)
  };
}
