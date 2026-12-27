// Optional invitation emails. Off unless SMTP_HOST is set (see README); nothing is ever sent otherwise.
//   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true for port 465), SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
const nodemailer = require('nodemailer');

const enabled = () => !!process.env.SMTP_HOST;
const appUrl = () => (process.env.APP_URL || 'http://localhost:' + (process.env.PORT || 3000)).replace(/\/+$/, '');

let transport = null;
const getTransport = () => transport || (transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
}));

// Keep one person from using the server to send lots of mail: at most 20 invitation emails per user per hour.
const sent = new Map();
function allowed(userId) {
  const now = Date.now(); const list = (sent.get(userId) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 20) { sent.set(userId, list); return false; }
  list.push(now); sent.set(userId, list); return true;
}

const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 100);

// Returns 'sent' | 'not_configured' | 'rate_limited' | 'failed'. Never throws.
async function sendInvite({ userId, to, inviter, what, title, role, hasAccount }) {
  if (!enabled()) return 'not_configured';
  if (!allowed(userId)) return 'rate_limited';
  const link = hasAccount ? appUrl() + '/boards.html' : appUrl() + '/signup.html?email=' + encodeURIComponent(to);
  const who = clean(inviter), what_ = what === 'card' ? 'the task' : 'the board';
  const access = role === 'viewer' ? 'view it (read only)' : 'edit it';
  const text = `${who} invited you to ${what_} "${clean(title)}" on My To-do list. You can ${access}.\n\n` +
    (hasAccount ? `Log in and open your boards page to accept or decline:\n${link}\n` : `Create an account with this email address (${to}) and the invitation will be waiting for you:\n${link}\n`) +
    `\nIf you were not expecting this, you can ignore this email.\n`;
  try {
    await getTransport().sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject: `${who} invited you to ${what_} "${clean(title)}"`, text,
    });
    return 'sent';
  } catch (e) {
    console.error('Could not send invitation email:', e.message);
    return 'failed';
  }
}

module.exports = { enabled, sendInvite, appUrl };
