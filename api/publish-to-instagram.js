// api/publish-to-instagram.js — Vercel Serverless Function
// Publishes images and captions to Instagram using Instagram Graph API

export default async function handler(req, res) {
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
    let { imageUrls, caption } = req.body;

    if (!imageUrls || !Array.isArray(imageUrls) || imageUrls.length === 0) {
      return res.status(400).json({ error: 'At least one image URL is required' });
    }

    caption = typeof caption === 'string' ? caption.trim() : '';

    // Instagram and mobile browsers require HTTPS URLs
    imageUrls = imageUrls.map(url => url.replace(/^http:\/\//, 'https://'));

    // Get credentials from environment variables
    const accessToken = process.env.INSTAGRAM_ACCESS_TOKEN;
    const accountId = process.env.INSTAGRAM_ACCOUNT_ID;

    if (!accessToken || !accountId) {
      console.error('Instagram credentials not configured');
      return res.status(500).json({
        error: 'Instagram credentials not configured',
        message: 'Please set INSTAGRAM_ACCESS_TOKEN and INSTAGRAM_ACCOUNT_ID in Vercel environment variables'
      });
    }

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    // Helper: create a single media container and poll until FINISHED
    async function createAndWaitContainer(imageUrl, extraParams = {}) {
      const res = await fetch(`https://graph.instagram.com/v19.0/${accountId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: imageUrl, access_token: accessToken, ...extraParams }),
      });
      const data = await res.json();
      if (!res.ok || !data.id) {
        if (res.status === 401) throw { status: 401, message: 'Access token is invalid or expired' };
        throw { status: res.status, details: data };
      }

      // Poll until Instagram finishes processing the image
      let status = 'IN_PROGRESS';
      let attempts = 0;
      while (status === 'IN_PROGRESS' && attempts < 10) {
        await sleep(2000);
        const statusRes = await fetch(
          `https://graph.instagram.com/v19.0/${data.id}?fields=status_code&access_token=${accessToken}`
        );
        status = (await statusRes.json()).status_code;
        attempts++;
        console.log(`Container ${data.id} status (attempt ${attempts}): ${status}`);
      }
      if (status !== 'FINISHED') throw { status: 500, message: `Container did not finish processing: ${status}` };
      return data.id;
    }

    let finalContainerId;

    if (imageUrls.length === 1) {
      // Single image post — container includes the caption
      finalContainerId = await createAndWaitContainer(imageUrls[0], caption ? { caption } : {});

    } else {
      // Carousel post:
      // Step 1 — create a child container for each image (no caption on children)
      const childIds = [];
      for (const url of imageUrls) {
        const id = await createAndWaitContainer(url, { is_carousel_item: true });
        childIds.push(id);
      }

      // Step 2 — create the carousel container (caption goes here when present)
      const carouselPayload = {
        media_type: 'CAROUSEL',
        children: childIds.join(','),
        access_token: accessToken,
      };
      if (caption) carouselPayload.caption = caption;

      const carouselRes = await fetch(`https://graph.instagram.com/v19.0/${accountId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(carouselPayload),
      });
      const carouselData = await carouselRes.json();
      if (!carouselRes.ok || !carouselData.id) throw { status: carouselRes.status, details: carouselData };

      // Step 3 — wait for the carousel container itself to finish processing
      let carouselStatus = 'IN_PROGRESS';
      let carouselAttempts = 0;
      while (carouselStatus === 'IN_PROGRESS' && carouselAttempts < 15) {
        await sleep(3000);
        const statusRes = await fetch(
          `https://graph.instagram.com/v19.0/${carouselData.id}?fields=status_code&access_token=${accessToken}`
        );
        carouselStatus = (await statusRes.json()).status_code;
        carouselAttempts++;
        console.log(`Carousel container ${carouselData.id} status (attempt ${carouselAttempts}): ${carouselStatus}`);
      }
      if (carouselStatus !== 'FINISHED') {
        throw { status: 500, message: `Carousel container did not finish processing: ${carouselStatus}` };
      }

      finalContainerId = carouselData.id;
    }

    // Final step — publish
    const publishRes = await fetch(`https://graph.instagram.com/v19.0/${accountId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creation_id: finalContainerId, access_token: accessToken }),
    });
    const publishData = await publishRes.json();

    if (!publishRes.ok) {
      if (publishRes.status === 429) return res.status(429).json({ error: 'Rate limited. Please try again later.' });
      return res.status(publishRes.status).json({ error: 'Failed to publish to Instagram', details: publishData });
    }

    return res.status(200).json({
      success: true,
      postId: publishData.id,
      message: 'Post published successfully to Instagram',
    });
  } catch (err) {
    console.error('Error publishing to Instagram:', err);
    if (err.status === 401) return res.status(401).json({ error: 'Invalid Instagram credentials', message: err.message });
    if (err.details)        return res.status(err.status || 500).json({ error: 'Failed to create media on Instagram', details: err.details });
    return res.status(500).json({ error: 'Internal server error', message: err.message });
  }
}
