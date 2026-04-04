// api/publish-to-instagram.js — Vercel Serverless Function
// Publishes images and captions to Instagram using Instagram Graph API

export default async function handler(req, res) {
  const allowed = process.env.ALLOWED_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    let { imageUrl, caption } = req.body;

    // Instagram and mobile browsers require HTTPS URLs
    if (imageUrl) imageUrl = imageUrl.replace(/^http:\/\//, 'https://');

    if (!imageUrl) {
      return res.status(400).json({ error: 'Image URL is required' });
    }

    if (!caption) {
      return res.status(400).json({ error: 'Caption is required' });
    }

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

    // Step 1: Create media container
    const createMediaUrl = `https://graph.instagram.com/v19.0/${accountId}/media`;
    const createMediaResponse = await fetch(createMediaUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: imageUrl,
        caption: caption,
        access_token: accessToken,
      }),
    });

    if (!createMediaResponse.ok) {
      const errorData = await createMediaResponse.json();
      console.error('Instagram media creation error:', errorData);

      // Handle specific errors
      if (createMediaResponse.status === 401) {
        return res.status(401).json({
          error: 'Invalid Instagram credentials',
          message: 'Access token is invalid or expired',
        });
      }

      return res.status(createMediaResponse.status).json({
        error: 'Failed to create media on Instagram',
        details: errorData,
      });
    }

    const mediaData = await createMediaResponse.json();
    const mediaId = mediaData.id;

    if (!mediaId) {
      return res.status(500).json({
        error: 'Failed to get media ID from Instagram',
        response: mediaData,
      });
    }

    // Step 2: Poll until Instagram has finished processing the media container.
    // Instagram needs time to fetch and validate the image from the URL before
    // it can be published. Attempting to publish immediately causes error 2207027.
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    let status = 'IN_PROGRESS';
    let attempts = 0;
    const maxAttempts = 10;

    while (status === 'IN_PROGRESS' && attempts < maxAttempts) {
      await sleep(2000); // wait 2 seconds between each check
      const statusRes = await fetch(
        `https://graph.instagram.com/v19.0/${mediaId}?fields=status_code&access_token=${accessToken}`
      );
      const statusData = await statusRes.json();
      status = statusData.status_code;
      attempts++;
      console.log(`Container status (attempt ${attempts}): ${status}`);
    }

    if (status !== 'FINISHED') {
      return res.status(500).json({
        error: 'Media container did not finish processing',
        status: status,
      });
    }

    // Step 3: Publish media
    const publishUrl = `https://graph.instagram.com/v19.0/${accountId}/media_publish`;
    const publishResponse = await fetch(publishUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        creation_id: mediaId,
        access_token: accessToken,
      }),
    });

    if (!publishResponse.ok) {
      const errorData = await publishResponse.json();
      console.error('Instagram publish error:', errorData);

      if (publishResponse.status === 429) {
        return res.status(429).json({
          error: 'Rate limited',
          message: 'Too many requests to Instagram. Please try again later.',
        });
      }

      return res.status(publishResponse.status).json({
        error: 'Failed to publish media to Instagram',
        details: errorData,
      });
    }

    const publishData = await publishResponse.json();
    const postId = publishData.id;

    return res.status(200).json({
      success: true,
      postId: postId,
      message: 'Post published successfully to Instagram',
    });
  } catch (err) {
    console.error('Error publishing to Instagram:', err);
    return res.status(500).json({
      error: 'Internal server error',
      message: err.message,
    });
  }
}
