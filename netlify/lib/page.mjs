/** Fetches public web pages for enrichment without reaching private networks. */
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

export function isBlockedAddress(address) {
  const family = isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedAddress(mapped[1]);
    if (lower === '::' || lower === '::1') return true;
    const first = parseInt(lower.split(':')[0] || '0', 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
  }
  return true;
}

/** Validation happens inside the connection's own DNS lookup, so a rebinding host cannot swap addresses. */
function guardedLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(item => isBlockedAddress(item.address))) {
      return callback(Object.assign(new Error('Blocked address.'), { code: 'EBLOCKED' }));
    }
    if (options?.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function once(url, { timeoutMs, maxBytes, lookup }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, { lookup, timeout: timeoutMs, headers: {
      'User-Agent': 'HiveMindBot/1.0 (+personal research library)', Accept: 'text/html,text/plain;q=0.8'
    }}, response => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) { response.resume(); resolve({ redirect: response.headers.location }); return; }
      const type = String(response.headers['content-type'] || '').toLowerCase();
      if (status !== 200 || !/text\/html|text\/plain|application\/xhtml/.test(type)) { response.resume(); reject(new Error(`Page not readable (${status}).`)); return; }
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) { response.destroy(); resolve({ html: Buffer.concat(chunks).toString('utf8') }); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Page took too long.')));
    request.on('error', reject);
  });
}

export async function safeGet(start, { timeoutMs = 8000, maxBytes = 1_000_000, maxRedirects = 3, lookup = guardedLookup } = {}) {
  let url = new URL(start);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported URL.');
    if (url.port && !['80', '443'].includes(url.port)) throw new Error('Unsupported port.');
    if (isIP(url.hostname.replace(/^\[|\]$/g, '')) && isBlockedAddress(url.hostname.replace(/^\[|\]$/g, ''))) throw new Error('Blocked address.');
    const result = await once(url, { timeoutMs, maxBytes, lookup });
    if (result.html !== undefined) return { finalUrl: url.href, html: result.html };
    url = new URL(result.redirect, url);
  }
  throw new Error('Too many redirects.');
}

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decode = value => value.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, match => entities[match]);
const meta = (html, name) => {
  const tag = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i'))?.[0] || '';
  return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || '').trim();
};
export function extractPage(html) {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '')).replace(/\s+/g, ' ').trim() || meta(html, 'og:title');
  const description = meta(html, 'description') || meta(html, 'og:description');
  const text = decode(html.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim().slice(0, 6000);
  return { title: title.slice(0, 240), description: description.slice(0, 500), text };
}
