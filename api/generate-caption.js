// api/generate-caption.js — Vercel Serverless Function
// Generates Instagram captions from images using Groq's vision model

export default async function handler(req, res) {
  // CORS headers must be set first — before any method check —
  // so the browser's preflight OPTIONS request also receives them.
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

  try {
    const { images, context } = req.body;

    if (!images || !Array.isArray(images) || images.length === 0) {
      return res.status(400).json({ error: 'At least one image is required' });
    }

    const apiKey = process.env.LLM_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'LLM API key not configured' });
    }

    // Build the prompt with session context
    const booksString = Array.isArray(context.books)
      ? context.books.join(', ')
      : context.books;

    const notesString = context.notes ? `\nSession Notes: ${context.notes}` : '';
    const dateString = context.date ? `\nDate: ${context.date}` : '';

    const prompt = `You are an Instagram caption writer. Create an engaging, concise caption (max 150 words) for a book reading session photo.

  Session Details:
  - Books discussed: ${booksString}${dateString}${notesString}

  Based on the image provided, write a caption that:
  1. Mentions the books being read
  2. Captures the reading/discussion vibe
  3. Includes relevant hashtags (#bookstagram, #bookclub, etc.)
  4. Is engaging and friendly
  5. Is suitable for Instagram

  Write only the caption text, no additional commentary.`;

    // Build messages with image(s)
    // For now, use the first image or all images as a single context
    const messages = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: prompt,
          },
          {
            type: 'image_url',
            image_url: {
              url: `data:image/jpeg;base64,${images[0]}`,
            },
          },
        ],
      },
    ];

    // Call Groq API with vision capability
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct', // Vision-capable model
        messages: messages,
        temperature: 0.7,
        max_tokens: 200,
      }),
    });

    if (!upstream.ok) {
      const errorData = await upstream.json();
      console.error('Groq API error:', errorData);
      return res.status(upstream.status).json({
        error: 'Failed to generate caption',
        details: errorData
      });
    }

    const data = await upstream.json();

    // Extract caption from response
    const caption = data.choices?.[0]?.message?.content || '';

    return res.status(200).json({
      caption: caption,
      tokens: data.usage,
    });
  } catch (err) {
    console.error('Error generating caption:', err);
    return res.status(500).json({
      error: 'Internal server error',
      message: err.message
    });
  }
}
