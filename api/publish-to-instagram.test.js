import test from 'node:test';
import assert from 'node:assert/strict';
import handler from './publish-to-instagram.js';

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

function createJsonResponse(payload, ok = true, status = ok ? 200 : 400) {
  return {
    ok,
    status,
    async json() {
      return payload;
    },
  };
}

async function withInstagramEnv(fn) {
  const originalToken = process.env.INSTAGRAM_ACCESS_TOKEN;
  const originalAccount = process.env.INSTAGRAM_ACCOUNT_ID;
  const originalPassword = process.env.SITE_PASSWORD;
  process.env.INSTAGRAM_ACCESS_TOKEN = 'token';
  process.env.INSTAGRAM_ACCOUNT_ID = 'account';
  delete process.env.SITE_PASSWORD;
  try {
    await fn();
  } finally {
    if (originalToken === undefined) delete process.env.INSTAGRAM_ACCESS_TOKEN;
    else process.env.INSTAGRAM_ACCESS_TOKEN = originalToken;
    if (originalAccount === undefined) delete process.env.INSTAGRAM_ACCOUNT_ID;
    else process.env.INSTAGRAM_ACCOUNT_ID = originalAccount;
    if (originalPassword === undefined) delete process.env.SITE_PASSWORD;
    else process.env.SITE_PASSWORD = originalPassword;
  }
}

test('publishes a single image without requiring a caption', async () => {
  await withInstagramEnv(async () => {
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    const calls = [];
    globalThis.setTimeout = callback => {
      callback();
      return 0;
    };
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url, options });
      if (String(url).includes('/media_publish')) return createJsonResponse({ id: 'post_1' });
      if (String(url).includes('fields=status_code')) return createJsonResponse({ status_code: 'FINISHED' });
      return createJsonResponse({ id: 'container_1' });
    };

    try {
      const req = { method: 'POST', headers: {}, body: { imageUrls: ['http://example.com/a.jpg'] } };
      const res = createResponse();

      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.postId, 'post_1');
      const createMediaPayload = JSON.parse(calls[0].options.body);
      assert.equal(createMediaPayload.image_url, 'https://example.com/a.jpg');
      assert.equal('caption' in createMediaPayload, false);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.setTimeout = originalSetTimeout;
    }
  });
});

test('omits blank carousel captions from the Instagram container payload', async () => {
  await withInstagramEnv(async () => {
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    const calls = [];
    let id = 0;
    globalThis.setTimeout = callback => {
      callback();
      return 0;
    };
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url, options });
      if (String(url).includes('/media_publish')) return createJsonResponse({ id: 'post_2' });
      if (String(url).includes('fields=status_code')) return createJsonResponse({ status_code: 'FINISHED' });
      id += 1;
      return createJsonResponse({ id: `container_${id}` });
    };

    try {
      const req = {
        method: 'POST',
        headers: {},
        body: { imageUrls: ['https://example.com/a.jpg', 'https://example.com/b.jpg'], caption: '   ' },
      };
      const res = createResponse();

      await handler(req, res);

      assert.equal(res.statusCode, 200);
      const carouselCall = calls.find(call => {
        if (!call.options.body) return false;
        return JSON.parse(call.options.body).media_type === 'CAROUSEL';
      });
      const carouselPayload = JSON.parse(carouselCall.options.body);
      assert.equal('caption' in carouselPayload, false);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.setTimeout = originalSetTimeout;
    }
  });
});

test('still rejects publish requests without image URLs', async () => {
  const req = { method: 'POST', headers: {}, body: { caption: '' } };
  const res = createResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'At least one image URL is required');
});
