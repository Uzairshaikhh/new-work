# Amazing Groups — AI, Customisation & Zero-Cost Policy

This document describes the features added on the `feature/ai-ecosystem` branch, how they work, what is genuinely AI and what is not, and how the ₹0 additional-AI-spend policy is enforced.

## 1. What is genuinely AI and what is not

| Feature | How it works | Label shown to users |
|---|---|---|
| Gift Concierge (chat) | **With Gemini on:** Gemini (free tier) reads the request plus earlier messages and picks from up to 30 real candidate products; any ID not in the catalogue is dropped. **Fallback / without Gemini:** a rule-based parser (quantity, budget, occasion, recipient, products, colours, city, deadline in English/Hindi/Marathi, follow-ups like "make it 300 and add pens") with whole-word matching over the real catalogue. Items you don't list (e.g. t-shirts) get an honest answer plus a "send this requirement to our team" request (Custom Product). | "Suggestions from our catalogue rules" or "Suggestions phrased by AI (Gemini free tier)" |
| Voice assistant | Browser Web Speech API (speech-to-text + text-to-speech). No server or paid speech API. Hidden where the browser lacks support; text chat always works. | — |
| Multilingual (EN/HI/MR) | Predefined, hand-written reply templates and keyword lists, not machine translation. Gemini (if enabled) replies in the chosen language. | — |
| Smart recommendations | Same rule-based scorer (`/api/ai/recommendations`). | "rule-based" |
| Gift Box Designer | Browser canvas: the box lid with the customer's logo finished to suit the packaging (gold foil on black, engraving on kraft/wood, etc.) beside the **actual product photos**. Not AI image generation. | "Preview composition of catalogue photos — not a photograph" |
| Branding Studio | **Realistic mockup engine** (browser, ₹0). The logo is perspective-warped into a 4-corner area on the product, follows the photo's lighting, and supports colour print, laser engraving (dark/light), embossing, and gold/silver foil. **Genuine AI (Gemini vision, free tier):** finds where the logo goes on each product photo once and saves it, so later customers get it instantly. Admins can review it, adjust it, or click "Detect with AI". | "MOCKUP PREVIEW — not a final production proof" |
| Visual Search | 64-bin colour histogram computed in the browser; compared with a product colour index. Matches colours and tones, not objects. | "colour match" |
| Gifting Calendar | Fixed-date occasions, plus lunar festivals shown as usual months (not guessed dates). `.ics` reminders generated in the browser. | — |
| Marketing generator (admin) | Templates by default; Gemini if enabled. Drafts need admin approval; nothing is auto-published. | "Template-based draft" or "Generated with Gemini" |
| Business insights (admin) | Fixed MongoDB aggregations matched to the question. Never invents numbers; unknown questions are refused. | "database query" |
| Enquiry assistant (admin) | Rule-based extraction, missing-info check and reply draft; optional Gemini polish. Never sends anything. | "Rule-based draft" or "Polished by Gemini" |
| Photo Studio (admin) | Browser canvas: resize, crop, compress, background colour, padding, near-white clean-up, quality checks. No AI background removal (see §5). | — |

## 2. AI provider

- **Only provider supported:** Google Gemini Developer API (REST, `generativelanguage.googleapis.com`).
- **Off by default.** It runs only when **all** of these are true:
  1. `GEMINI_API_KEY` is set on the server.
  2. An admin enables it in **AI Control Centre**.
  3. The admin ticks "this key's project has **no billing account**".
  4. A model name is entered that doesn't contain `pro`, `ultra`, `image`, `imagen`, `veo` or `argon` (model families reported to have no free tier).
  5. Today's Gemini request count is below the admin's **daily cap** (default 15).
  6. The provider is not in a cooldown after an error.
- **Free-tier limits change often** and sources disagree, so they are not hard-coded. Check your project's current limits in Google AI Studio before choosing a model.
- **Data terms:** on the free tier, Google may use inputs to improve its products. We send only anonymised requirement text (emails, phone numbers and links are stripped) and product names, IDs and categories. We never send customer names, contact details, logos or images.

## 3. Quota exhaustion and error behaviour

| Gemini response | What happens |
|---|---|
| 429, rate limit | Paused for 2 minutes; the rule-based answer is used. |
| 429, quota exhausted | Paused for 6 hours; the rule-based answer is used. |
| 401/403 (key / billing / permission) | Paused until an admin re-saves AI settings. |
| 404 model not found | Paused until an admin re-saves AI settings. |
| Daily cap reached | No call is made; logged as `daily_cap_reached`. |

There are **no retries and no fallback to any other (paid) model**. Customers see: *"AI assistance is temporarily unavailable, so these suggestions come from our catalogue rules."* Every failure is logged and shown in the AI Control Centre.

**Hard guarantee:** with a key from a project with no billing account, Google rejects requests over the free quota instead of charging. Additional AI spend is therefore ₹0.

## 4. Switches

- **Global AI switch** turns every AI tool off. The storefront, search, products and enquiries keep working.
- **Per-feature switches:** concierge, gift box, branding, visual search, voice, multilingual, calendar, marketing, analytics, image processing.
- No switch can enable billing or a paid model.

## 5. Resource limits and disabled features

- **No local AI models were installed.** Render's free instance (512 MB RAM, shared CPU, sleeps when idle) cannot run LLMs, Sentence-Transformers, FAISS, CLIP or background-removal models without crashing or slowing the site.
- **AI background removal: not included.** Server-side models are too heavy for the host, and the common in-browser library (`@imgly/background-removal`) is AGPL-licensed. Photo Studio offers a simple near-white background clean-up and clearly labels it as not AI.
- **AI image generation/editing: not included.** Google's image models (e.g. Gemini Flash Image) have **no free tier**, and generic free models redraw and distort logos. Previews use the realistic mockup engine instead, and AI is used only to *locate* the logo area (free-tier vision).
- **Visual search index** is built in the admin's browser (AI Control Centre → "Index remaining products"), so the server does no image processing. Re-run it after adding products.

## 6. Browser API dependencies

| API | Used for | Fallback |
|---|---|---|
| Canvas 2D | Gift box preview, branding mockup, colour histograms, photo studio | n/a (supported by all modern browsers) |
| Web Speech `SpeechRecognition` | Voice input (Chrome, Edge, Safari) | Mic button hidden; type instead |
| `speechSynthesis` | Read replies aloud | Speaker button hidden |
| `localStorage` | Calendar events, chat language | Feature works without persistence |

Images from hosts without CORS headers cannot be exported from a canvas. The tools detect this and still submit the request without the mockup.

## 7. Customer customisation requests

- **Collection:** `customer_customization_requests`. Reference IDs come from `counters` and look like `AG-2026-0001`.
- **Duplicate protection:** every submission carries a `client_token`, and a retry returns the same reference ID.
- **Prices and product names** are resolved on the server from MongoDB. An estimate is stored **only** when every product has a real listed price. (Currently no products have prices, so none is shown.)
- **Uploads** must be PNG, JPG or WEBP (checked by magic bytes), up to 5 MB. They are stored in Cloudinary as **authenticated (private)** assets and shown to admins only through the authenticated `/api/admin/customization/files/{id}` proxy.
- **Rate limits:** 8 submissions and 20 uploads per hour per IP, plus a honeypot field.
- **Chat logs:** full chat logs are not stored. A chat summary is saved only when the customer ticks the consent box.
- **Statuses:** NEW, UNDER_REVIEW, QUOTATION_SENT, APPROVED, IN_PRODUCTION, COMPLETED, REJECTED, CANCELLED. Every change is recorded in the request's history.

## 8. New collections

`customer_customization_requests`, `customer_uploads`, `counters`, `ai_usage_logs` (TTL: 90 days), `ai_marketing_campaigns`, `product_colour_index`. Settings documents in `settings`: `ai_settings`, `ai_provider_state`, `popular_corporate`.

## 9. Environment variables

| Variable | Required | Notes |
|---|---|---|
| `MONGO_URL`, `DB_NAME`, `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` | yes | unchanged |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | for uploads | Without them the server still starts; uploads return 503. |
| `GEMINI_API_KEY` | optional | Use a key from a Google project with **no billing account**. |
| `GEMINI_BASE_URL` | never in production | Only for local testing against a stand-in server. |
| `CORS_ORIGINS` | optional | unchanged |

## 10. Remaining non-AI operational costs

Render hosting, MongoDB Atlas and Cloudinary usage are billed (or limited) under your existing plans. These features add some storage (requests, uploaded logos and mockups) and a few small API calls. They don't need any plan upgrade.

## Product Personalisation Studio (`/customise/<productId>`, also `/branding-studio`)

Browser-only (HTML Canvas), ₹0, no AI needed. "Customise This Product" button on every product page (hidden when the product's personalisation is switched off).

- Customer: upload a logo (PNG/JPG/WEBP/SVG; unsafe SVGs are rejected), add up to N text items (names, company, message; fonts, bold/italic, alignment, colour), choose the finish (print, engraving, emboss, foil), move/resize/rotate/reshape on the product photo, switch product views and colours, undo/redo, original-photo toggle, download a watermarked PNG.
- Rendering is a perspective warp + the photo's own lighting, so the design sits ON the product. It is labelled as a visual mockup.
- Before submitting, the customer must press "Review my design" and tick approval; the server also refuses an unapproved personalisation request.
- Saved with the request (`request_type: personalisation`): one finished preview per designed view (`files.mockups`), the logo, the original SVG (`files.artwork`), and `design` (every layer's text, font, colour, finish and position). Admin → Custom Requests → Product Personalisation.

Admin → Products → edit → **Personalisation Studio** (stored as `product.customization`):
`enabled`, `allow_logo`, `allow_text`, `max_text_items`, `max_logo_scale`, `methods` (finishes offered), `fonts`, `text_colours`, `views[]` (`image`, `label`, `colour`, `logo_zone`, `text_zone`), `notes`.
With no views ticked, every product photo is offered and the quick logo position (or the AI-detected one) is used.
Fonts are device/site fonts only, so nothing extra is downloaded.
