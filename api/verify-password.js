// api/verify-password.js — Vercel Serverless Function
// Lightweight endpoint used by the frontend overlay to validate
// the site password before letting the user into the studio.

export default function handler(req, res) {
  const allowed = process.env.ALLOWED_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-site-password');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const sitePassword = process.env.SITE_PASSWORD;
  if (sitePassword && req.headers['x-site-password'] !== sitePassword) {
    return res.status(401).json({ error: 'Unauthorised' });
  }

  const userName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!userName) {
    return res.status(400).json({ error: 'Name is required' });
  }

  return res.status(200).json({ ok: true, name: userName });
}
