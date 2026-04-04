# saturday-reads-api

Vercel serverless backend for the Saturday Reads Post Studio. Handles all external API communication — Groq (caption generation), Cloudinary (image signing), and Instagram Graph API (publishing). No credentials ever reach the browser.

---

## Project structure

```
saturday-reads-api/
├── api/
│   ├── backend.js              # Original LLM proxy (general purpose)
│   ├── generate-caption.js     # POST /api/generate-caption
│   ├── cloudinary-sign.js      # POST /api/cloudinary-sign
│   └── publish-to-instagram.js # POST /api/publish-to-instagram
├── vercel.json                 # Per-function memory + timeout config
└── .env                        # Local dev only — never commit this
```

---

## How Vercel serverless functions work (no web server needed)

This is the key architectural point. In a traditional Node.js app you would write:

```js
import express from 'express'
const app = express()
app.post('/api/generate-caption', handler)
app.listen(3000)
```

Vercel eliminates all of that. Instead, **every file inside the `api/` directory automatically becomes an HTTP endpoint**. The file path is the route:

| File | Route |
|------|-------|
| `api/generate-caption.js` | `POST /api/generate-caption` |
| `api/cloudinary-sign.js` | `POST /api/cloudinary-sign` |
| `api/publish-to-instagram.js` | `POST /api/publish-to-instagram` |

Each file exports a single default function with the signature `(req, res)` — the same interface as Express route handlers. Vercel's runtime calls this function when a matching HTTP request arrives. You don't start a server, bind a port, or manage process lifecycle. Vercel does all of that.

```js
// This IS the entire server. No express, no http.createServer, no app.listen.
export default async function handler(req, res) {
  res.status(200).json({ hello: 'world' })
}
```

Each function runs in isolation as a short-lived Lambda. It starts on the first request, handles it, and is torn down. This is why they're called "serverless" — a server exists, but you never manage it.

---

## Setup

### 1. Prerequisites

- Node.js 18+
- A [Vercel](https://vercel.com) account
- A [Groq](https://console.groq.com) account (free tier works)
- A [Cloudinary](https://cloudinary.com) account (free tier works)
- An Instagram Business or Creator account
- A Meta Developer app with Instagram Graph API access

### Getting your Instagram Access Token and Account ID

Meta's developer dashboard has changed significantly. Here is the exact flow that works as of 2026:

**1. Create a Meta Developer app**
- Go to `https://developers.facebook.com/apps` → **Create App**
- When asked *"Which business portfolio does this app belong to?"* → skip / select **"I don't want to connect a business portfolio yet"** — linking a Business Manager causes role/permission errors for personal tools
- App type → **Business**

**2. Add Instagram use case**
- On the app dashboard → **Use Cases** → **"Manage messaging & content on Instagram"** → Customize
- Left sidebar → **API setup with Instagram login**
- Click **"Add all required permissions"**
- Then go to **Permissions and features** and also add **`instagram_content_publish`**

**3. Add yourself as an Instagram Tester (required before generating a token)**
- Left sidebar → **Roles** → **Roles**
- Click the **"More ▼"** dropdown in the tab bar — **Instagram Testers** is hidden here
- Click **Add Instagram Testers** → enter your Instagram username → Submit
- On your phone open Instagram → **Settings → Apps and Websites** → accept the pending invite from your app

**4. Generate the access token**
- Back on **API setup with Instagram login** → **Step 2: Generate access tokens** → **Add account**
- Log in with your Instagram account → a token will appear
- Copy it → this is `INSTAGRAM_ACCESS_TOKEN`

**5. Get your Instagram Account ID**
```bash
curl "https://graph.instagram.com/me?fields=id,username&access_token=<YOUR_TOKEN>"
```
The `id` in the response is your `INSTAGRAM_ACCOUNT_ID`.

> **Note:** This token is short-lived (1 hour). Exchange it for a long-lived token (60 days):
> ```bash
> curl "https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=<APP_SECRET>&access_token=<SHORT_TOKEN>"
> ```
> Refresh it before expiry with `GET /refresh_access_token?grant_type=ig_refresh_token&access_token=<token>`

### 2. Clone and install

```bash
git clone <your-repo>
cd saturday-reads-api
npm install   # if you add any dependencies later
```

Currently there are no npm dependencies — the code only uses Node built-ins (`crypto`) and the global `fetch` (available in Node 18+).

### 3. Environment variables

For **local development**, create a `.env` file:

```env
LLM_API_KEY=gsk_...              # Groq API key
CLOUDINARY_CLOUD_NAME=mycloud    # Top-left on Cloudinary dashboard
CLOUDINARY_API_KEY=123456789     # Settings → Access Keys
CLOUDINARY_API_SECRET=abc...     # Settings → Access Keys (keep secret)
INSTAGRAM_ACCESS_TOKEN=EAAb...   # Long-lived token from Meta
INSTAGRAM_ACCOUNT_ID=1784140...  # Instagram Business Account ID
```

For **production**, add these in:
> Vercel Dashboard → your project → Settings → Environment Variables

The `.env` file is for `vercel dev` only. It is never deployed and should be in `.gitignore`.

### 4. Run locally

```bash
npx vercel dev
```

This starts a local server (default: `http://localhost:3000`) that emulates the Vercel runtime, including routing and environment variable injection.

### 5. Deploy

```bash
npx vercel --prod
```

Note the deployed URL (e.g. `https://saturday-reads-api.vercel.app`) — you'll need it in the frontend's `PROXY_URL` constant.

---

## API reference

### `POST /api/generate-caption`

Generates an Instagram caption from session photos using Groq's vision model.

**Request body:**
```json
{
  "images": ["<base64_string>", "..."],
  "context": {
    "books": ["Atomic Habits — James Clear"],
    "date": "Saturday, 3 April 2026",
    "notes": "Rainy day session, great turnout"
  }
}
```

**Response:**
```json
{
  "caption": "Another cozy Saturday with our noses in books...",
  "tokens": { "prompt_tokens": 120, "completion_tokens": 80 }
}
```

**How it works:**
1. Validates input (images array, context.books required)
2. Builds a structured prompt embedding the session details
3. Sends the first image as a base64 data URL alongside the prompt to Groq (`llama-2-vision-90b-32k`)
4. Extracts `choices[0].message.content` from the OpenAI-compatible response and returns it

---

### `POST /api/cloudinary-sign`

Returns a short-lived signed upload token. The browser uses this to upload directly to Cloudinary — the actual image bytes never pass through Vercel.

**Request body:** `{}` (empty)

**Response:**
```json
{
  "signature": "a3f9...",
  "timestamp": 1712134800,
  "cloudName": "mycloud",
  "apiKey": "123456789"
}
```

**How signing works:**

Cloudinary's signed upload requires a SHA-256 hash of the upload parameters concatenated with your API secret:

```
signature = SHA256("timestamp=<ts>" + API_SECRET)
```

This signature proves the upload was authorised by someone who knows the secret, without the secret ever leaving the server. The browser sends `{ api_key, timestamp, signature }` to Cloudinary alongside the file. Cloudinary recomputes the hash on its side — if they match, the upload is accepted.

The `apiKey` (not `apiSecret`) is safe to send to the browser. It identifies your account but cannot be used to sign requests without the secret.

---

### `POST /api/publish-to-instagram`

Publishes a photo and caption to Instagram via the Graph API.

**Request body:**
```json
{
  "imageUrl": "https://res.cloudinary.com/mycloud/image/upload/v1/.../photo.jpg",
  "caption": "Another cozy Saturday..."
}
```

**Response:**
```json
{
  "success": true,
  "postId": "17846368219941196"
}
```

**How it works (two-step Instagram publish):**

Instagram's API does not accept a direct "post this image" call. It uses a two-step container pattern:

```
Step 1: Create a media container
POST /v19.0/{accountId}/media
  → { image_url, caption, access_token }
  ← { id: "container_id" }        ← not yet published

Step 2: Publish the container
POST /v19.0/{accountId}/media_publish
  → { creation_id: "container_id", access_token }
  ← { id: "post_id" }             ← now live on Instagram
```

The separation exists so Instagram can validate the image (format, dimensions, size) before it goes live. If validation fails, you get an error on step 1 rather than a broken post.

---

## `vercel.json` — per-function configuration

```json
{
  "functions": {
    "api/generate-caption.js": { "memory": 512, "maxDuration": 30 },
    "api/cloudinary-sign.js":  { "memory": 128, "maxDuration": 10 },
    "api/publish-to-instagram.js": { "memory": 256, "maxDuration": 30 }
  }
}
```

- `memory` — RAM in MB allocated to the Lambda. Higher memory also means more CPU. `generate-caption` gets more because it processes base64 image data.
- `maxDuration` — maximum seconds before the function times out. Groq and Instagram calls can take several seconds.

---

## Security model

| What | Where it lives | Why |
|------|---------------|-----|
| `LLM_API_KEY` | Vercel env var | Never in browser — prevents API abuse |
| `CLOUDINARY_API_SECRET` | Vercel env var | Used only to sign; never sent to client |
| `CLOUDINARY_API_KEY` | Sent in sign response | Safe — cannot sign without the secret |
| `CLOUDINARY_CLOUD_NAME` | Sent in sign response | Public identifier, not sensitive |
| `INSTAGRAM_ACCESS_TOKEN` | Vercel env var | Full account access — must stay server-side |
| `INSTAGRAM_ACCOUNT_ID` | Vercel env var | Not a secret, but kept server-side for simplicity |

The frontend receives **no credentials at all**. It only exchanges data: base64 image bytes in, caption text and post ID out.
