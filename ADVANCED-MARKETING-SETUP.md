# Amma Home Foods — Advanced Marketing & Festival Campaign System

## Included
- 2026 Telangana festival campaign calendar: Vinayaka Chavithi, Saddula Bathukamma, Vijaya Dasami/Dasara, Deepavali, Kartika Purnima, Christmas.
- 7-day pre-event campaign windows.
- Approval workflow: draft -> pending approval -> approved -> active/expired by time.
- Priority handling for overlapping festivals.
- Premium announcement marquee, hero, offer, countdown, featured products and CTA.
- Admin Marketing > Festival Campaigns studio.
- Graphical monthly campaign calendar.
- Drag/drop homepage campaign section ordering.
- AI campaign copy generation (provider configured through environment variables).
- AI festival hero image generation and Cloudinary storage.
- Campaign media uploads to Cloudinary.
- Server-authoritative coupon validation and order discount calculation.
- Campaign analytics for views, CTA clicks, contact clicks and product clicks.
- Explicit admin-triggered WhatsApp/email/Instagram/push campaign delivery.
- Customer marketing opt-in is required for email/WhatsApp broadcasts.
- Optional browser push subscription and service worker.
- Optional external festival feed sync; external events create data only and never auto-publish.
- Existing Razorpay, COD, Shiprocket, auth, products, orders and checkout remain in the same application.

## New backend environment variables
Do not copy secret values from any existing .env into source control.

AI:
AI_API_KEY=
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=
AI_IMAGE_MODEL=
FESTIVAL_CALENDAR_URL=

Instagram publishing (optional):
INSTAGRAM_PAGE_ACCESS_TOKEN=
INSTAGRAM_BUSINESS_ACCOUNT_ID=

Browser push (optional):
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:orders@ammahomepickles.in

Frontend:
VITE_VAPID_PUBLIC_KEY=
VITE_WHATSAPP_ORDER_NUMBER=

Existing production variables remain unchanged.

## Local test
Frontend:
cd frontend
npm install
npm run build
npm run dev

Backend:
cd backend
python -m pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

Test:
GET /api/health
GET /api/campaigns/active
GET /api/admin/campaigns (admin token)

## Important
The campaign offer text is presentation only. Real discounts are calculated server-side through the coupon collection. Never trust a frontend price or discount.

AI output is always a draft. An admin must approve it before it can become an active campaign.

Instagram, WhatsApp, email and push delivery only operate when the corresponding provider configuration exists. Broadcasts are explicit admin actions; customer marketing opt-in is required where applicable.

## Production deployment
1. Add only the new environment variable names/values required by the services you actually enable.
2. Deploy backend and frontend.
3. Verify /api/campaigns/active.
4. Open Admin > Festival Campaigns.
5. Review and approve campaigns.
6. Test a coupon in checkout.
7. Test a campaign media upload.
8. If using push, configure HTTPS and VAPID public/private keys.
9. If using Instagram, provide a publicly reachable campaign image URL and valid Meta/Instagram business credentials.
