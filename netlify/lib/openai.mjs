/** Thin OpenAI client. The API key stays on the server; callers inject fetch for tests. */
export const EMBED_DIMENSIONS = 512;

export function createOpenAI({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const embedModel = env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
  const chatModel = env.OPENAI_CHAT_MODEL || 'gpt-4o-mini';
  async function call(path, body, timeoutMs) {
    const response = await fetchImpl(`https://api.openai.com/v1/${path}`, {
      method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: JSON.stringify(body)
    });
    // Provider bodies can echo request content, so they are never forwarded.
    if (!response.ok) throw Object.assign(new Error('AI provider error.'), { status: response.status === 429 ? 429 : 502 });
    return response.json();
  }
  return {
    embedModel, chatModel,
    async embed(texts) {
      const vectors = [];
      let tokens = 0;
      for (let i = 0; i < texts.length; i += 100) {
        const batch = texts.slice(i, i + 100);
        const result = await call('embeddings', { model: embedModel, input: batch,
          dimensions: EMBED_DIMENSIONS, encoding_format: 'float' }, 20000);
        if (!Array.isArray(result.data) || result.data.length !== batch.length) throw new Error('Missing embeddings.');
        for (const item of [...result.data].sort((a, b) => a.index - b.index)) vectors.push(item.embedding.map(n => Math.round(n * 1e5) / 1e5));
        tokens += result.usage?.total_tokens || 0;
      }
      return { vectors, tokens };
    },
    async chat(messages, { json = false, maxTokens = 500 } = {}) {
      const result = await call('chat/completions', { model: chatModel, messages, max_tokens: maxTokens, temperature: 0.2,
        ...(json ? { response_format: { type: 'json_object' } } : {}) }, 30000);
      const content = result.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error('Empty AI response.');
      return { content, tokens: result.usage?.total_tokens || 0 };
    }
  };
}

export function cosine(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
