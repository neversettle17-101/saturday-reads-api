// api/verify-password.js — Vercel Serverless Function
// Compatibility endpoint for clients that previously checked a site password.

export default function handler(req, res) {
  const allowed = process.env.ALLOWED_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-site-password');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const userName = typeof req.body?.name === 'string' ? req.body.name : '';

  return res.status(200).json({ ok: true, name: userName });
}
