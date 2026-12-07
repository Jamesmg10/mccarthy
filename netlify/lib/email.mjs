/** Sends transactional email through Resend or Brevo. Neither needs a library, only an API key. */
const TIMEOUT_MS = 10000;

function parseFrom(value) {
  const match = String(value || '').match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
  return match ? { name: (match[1] || '').trim() || 'HiveMind', email: match[2].trim() } : { name: 'HiveMind', email: String(value || '').trim() };
}

export function createMailer({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const from = env.EMAIL_FROM || '';
  const provider = from && env.RESEND_API_KEY ? 'resend' : from && env.BREVO_API_KEY ? 'brevo' : null;
  async function post(url, headers, body) {
    const response = await fetchImpl(url, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    // Provider responses can echo addresses and keys, so only the status is reported.
    if (!response.ok) throw new Error(`Email provider rejected the message (${response.status}).`);
  }
  return {
    configured: !!provider, provider,
    async send({ to, subject, text, html }) {
      if (!provider) throw new Error('Email is not configured.');
      if (provider === 'resend') return post('https://api.resend.com/emails', { Authorization: `Bearer ${env.RESEND_API_KEY}` }, { from, to: [to], subject, text, html });
      const sender = parseFrom(from);
      return post('https://api.brevo.com/v3/smtp/email', { 'api-key': env.BREVO_API_KEY }, { sender, to: [{ email: to }], subject, textContent: text, htmlContent: html });
    }
  };
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function resetEmail(link) {
  const text = `Someone asked to reset the password for your HiveMind account.\n\nChoose a new password here:\n${link}\n\nThis link works once and expires in 1 hour. If you did not ask for this, you can ignore this message and your password will stay the same.`;
  const html = `<p>Someone asked to reset the password for your HiveMind account.</p><p><a href="${escapeHtml(link)}">Choose a new password</a></p><p>This link works once and expires in 1 hour. If you did not ask for this, you can ignore this message and your password will stay the same.</p>`;
  return { subject: 'Reset your HiveMind password', text, html };
}

export function verificationEmail(link) {
  const text = `Welcome to HiveMind.\n\nConfirm your email address to finish creating your account:\n${link}\n\nThis link works once and expires in 24 hours. If you did not sign up, you can ignore this message.`;
  const html = `<p>Welcome to HiveMind.</p><p>Confirm your email address to finish creating your account:</p><p><a href="${escapeHtml(link)}">Confirm my email</a></p><p>This link works once and expires in 24 hours. If you did not sign up, you can ignore this message.</p>`;
  return { subject: 'Confirm your HiveMind email', text, html };
}
