# Digital Image Enhancement System (DIES)

A full-stack Digital Image Processing studio built with React, TypeScript, Tailwind CSS, Recharts, Firebase Authentication & Firestore, and a real server-side image-processing engine (Node.js/Express + `sharp` pixel-level DSP for the live preview runtime, plus a structured Python/FastAPI + OpenCV reference backend in `backend/`).

## Features
- **Authentication & Security**: Firebase Google Sign-In, email/password registration & sign-in, password reset, email verification prompt, and cryptographic ID token verification on protected `/api/v1/*` routes.
- **Enhancement Studio**: Interactive before/after comparison slider (with side-by-side mode, zoom, and fullscreen), clipboard paste (`Ctrl+V`), brightness, contrast, exposure (EV), gamma LUT correction, saturation, sharpness, and conventional DSP presets (`Balanced`, `Strong`, `Restoration`, `Auto Correction`, `HD Upscale`).
- **Histogram Processing**: Real grayscale & RGB 256-bin histograms via Recharts, global CDF equalization, Adaptive Histogram Equalization (AHE), CLAHE, and percentile contrast stretching.
- **Noise Reduction**: Gaussian blur, median filter, edge-preserving bilateral filter, and patch-based Non-Local Means denoising.
- **Image Sharpening**: Unsharp masking, Laplacian (4- and 8-neighbor), high-pass filtering, and gradient-weighted edge enhancement.
- **Edge Detection**: Sobel, Prewitt, Roberts Cross, and 5-stage Canny (smoothing, gradients, NMS, double threshold, hysteresis) with 3-stage preview strip.
- **Segmentation & Morphology**: Binary, binary inverse, adaptive mean, Otsu optimal thresholding, erosion, dilation, opening, and closing.
- **Color Processing**: BT.601 grayscale, independent RGB & HSV channel decomposition with per-channel downloads, RGB gains, and HSV adjustment.
- **Transformations**: Rotation, horizontal/vertical flips, crop coordinates, and resize with nearest-neighbor, bilinear, or bicubic interpolation.
- **Image Analysis**: Image dimensions, format, color mode, channel statistics (mean, σ, min, max), and real full-reference MSE, PSNR, and windowed SSIM metrics.
- **Batch Processing**: Process up to 12 images in one pipeline and download individual results or a single ZIP archive.
- **Image Compression**: Authenticated JPEG, WebP, optional AVIF, and lossless PNG/WebP compression with iterative target-size search, dimension/metadata controls, before/after previews, per-image downloads, and ZIP export. Compression uploads support images up to 50 MB each (100 MB combined per batch).
- **Persistent History & Custom Presets**: Per-user Firestore storage secured with hardened `firestore.rules`.

## Local Development (Live Node.js + Vite Full-Stack)
```bash
npm install
npm run dev
```
The server starts on `http://localhost:3000`.

## Deploying the Web App and API

The Vercel deployment serves the frontend; image-processing API requests are sent to `https://dies-studio.onrender.com`. Production builds use this API by default; set `VITE_API_BASE_URL` in Vercel if the backend uses a different URL. The Render blueprint allows `https://dies-studio.vercel.app` through `APP_URL`; add any additional frontend origins to `ALLOWED_ORIGINS`.

## Running the Optional Python FastAPI Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest
```
Swagger OpenAPI documentation is available at `http://localhost:8000/docs`.

## Firestore Security Rules
Security rules are defined in `firestore.rules` and audited with:
```bash
npm run lint:rules
```
Please review and harden the rules before sharing an application broadly.

## Environment Variables
See `.env.example` and `backend/.env.example`. Never commit private service account keys or credentials.

## Enabling Email/Password Login
Google Sign-In works immediately. To allow Email/Password registration in your Firebase project, enable **Email/Password** in Firebase Console → Authentication → Sign-in method.

## Polar Billing (Pro plan)

Plan resolution is live from Polar — no Firebase service account needed:

1. Polar dashboard → Settings → Developers → Access tokens → create an
   organization access token with scopes `customers:read` and
   `subscriptions:read`.
2. Set it as Render env `POLAR_ACCESS_TOKEN` (server-only, never frontend).

On sign-in the client calls `GET /api/plan` with the Firebase ID token;
the server matches the token email to a Polar customer (falling back to
the `reference_id=<uid>` metadata the pricing-page checkout link appends,
alongside `customer_email`) and returns `pro` for an active/trialing
subscription, otherwise `free`. Answers are cached 5 minutes per user
(server and sessionStorage). If `POLAR_ACCESS_TOKEN` is missing or Polar
is unreachable the endpoint returns `plan: null` and the client falls
back to the Firestore `profile.plan`.

### Optional: webhook → Firestore sync

Endpoint: `POST /api/webhooks/polar` on the Render backend
(production: `https://dies-studio.onrender.com/api/webhooks/polar`).
This is optional belt-and-braces; without the env below it verifies the
signature (if a secret is set), logs, and acks 200 as a no-op.

1. Polar dashboard → Settings → Webhooks → Add endpoint with the URL above.
   Subscribe to: `subscription.created`, `subscription.active`,
   `subscription.canceled`, `subscription.revoked`, `order.paid`.
2. Copy the endpoint signing secret into Render env `POLAR_WEBHOOK_SECRET`.
3. Firebase Console → Project settings → Service accounts → Generate new
   private key. Put the full JSON (one line) into Render env
   `FIREBASE_SERVICE_ACCOUNT_JSON`. Never commit it.
4. Publish the updated `firestore.rules` (allows the server-set
   `polarCustomerId` / `polarSubscriptionId` profile fields; clients still
   cannot change `plan` themselves).

With both env vars set, the webhook matches by `reference_id` first, then
email, and sets `users/{uid}.plan` to `pro` on activation and back to
`free` when the subscription is revoked/ended.
