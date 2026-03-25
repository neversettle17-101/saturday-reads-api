// api/llm-proxy.js — Vercel Serverless Function
// Proxies requests to Anthropic so the API key never leaves the server.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const allowed = process.env.ALLOWED_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const apiKey = process.env.LLM_API_KEY;
  
  // Define the model here or in your Vercel Environment Variables
  // This prevents the user from requesting a more expensive model.
  const SELECTED_MODEL = "llama-3.3-70b-versatile";

  try {
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: SELECTED_MODEL, // Hardcoded model selection
        messages: req.body.messages, // Only take the messages from the user
        temperature: 0.7, // You can also lock down parameters like this
      }),
    });

    const data = await upstream.json();
    return res.status(upstream.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}