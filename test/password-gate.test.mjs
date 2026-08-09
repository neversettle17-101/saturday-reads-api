import assert from 'node:assert/strict';
import test from 'node:test';

import cloudinarySign from '../api/cloudinary-sign.js';
import generateCaption from '../api/generate-caption.js';
import publishToInstagram from '../api/publish-to-instagram.js';
import verifyPassword from '../api/verify-password.js';

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

test('verify-password accepts requests without checking x-site-password', () => {
  process.env.SITE_PASSWORD = 'secret';

  const res = createResponse();
  verifyPassword({ method: 'POST', headers: {}, body: { name: 'Asha' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, name: 'Asha' });
});

test('cloudinary-sign reaches credential validation without x-site-password', () => {
  process.env.SITE_PASSWORD = 'secret';
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;

  const res = createResponse();
  cloudinarySign({ method: 'POST', headers: {}, body: {} }, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, 'Cloudinary credentials not configured');
});

test('generate-caption reaches request validation without x-site-password', async () => {
  process.env.SITE_PASSWORD = 'secret';

  const res = createResponse();
  await generateCaption({ method: 'POST', headers: {}, body: {} }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'At least one image is required');
});

test('publish-to-instagram reaches request validation without x-site-password', async () => {
  process.env.SITE_PASSWORD = 'secret';

  const res = createResponse();
  await publishToInstagram({ method: 'POST', headers: {}, body: {} }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'At least one image URL is required');
});
