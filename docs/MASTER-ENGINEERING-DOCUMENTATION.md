# AMMA HOME FOODS — Website & Shared Business API
## Complete Product & Engineering Documentation

**Document type:** Product Requirements Document (PRD) • Design Rulebook • Architecture • Database Catalogue • API Catalogue • Authentication & Security • Integrations • Deployment • Testing • Debugging • Source of Truth  
**Baseline date:** 2026-12-22  
**Repository:** [ammahomefoods02/AmmaHomePickles_Website](https://github.com/ammahomefoods02/AmmaHomePickles_Website)  
**Baseline branch / commit:** `main` / `82f2c73a7b75346e0b6e1a50fa29e6c5b180bd63`  
**Website domain(s) represented in source:** `https://ammahomepickles.in`, `https://www.ammahomepickles.in`  
**Shared production API:** `https://api.ammahomepickles.in` (frontend API base must end with `/api`)  
**Database name default:** `amma-home-pickles-app`

> This document describes the current Website repository main branch and the backend/API contract used by the Android app. It is source-based, not a production certification. Live provider credentials, hosting dashboard settings, DNS, payment settlements, delivery accounts and production data are not exposed by source code and must be verified in their respective provider consoles. Update this document whenever UI routes, API contracts, database behavior, security, integrations or deployment topology change.

---

## 1. Executive Summary

Amma Home Foods is a full-stack online storefront and operations platform for the food business. The Website repository contains a React/Vite/TypeScript storefront and a FastAPI/MongoDB backend. It supports customer browsing, account authentication, OTP verification, address management, checkout, COD and Razorpay, order history and tracking, invoices, product management, admin order operations, shipping, transactional messaging, campaign management and notification delivery.

The Website API is also the **single production business API** used by the separate Android/customer app. The Website backend is authoritative for customer identity, product catalogue, variant prices, offer/coupon rules, addresses, order totals, payment verification, shipment state, notifications and administrator authorization.

## 2. Product Requirements Document (PRD)

### 2.1 Product goals
- Provide a reliable, mobile-responsive ordering channel for Amma Home Foods.
- Present the Pickles and Pindi Vantalu catalogue, product variants, current offers and product imagery.
- Allow customers to create accounts, sign in, manage delivery addresses and place orders.
- Support COD and verified Razorpay online payments.
- Provide authenticated order history, order details, invoice download and order tracking.
- Give administrators operational control over products, orders, customers, shipping, payments, delivery settings and marketing.
- Send transactional notifications without making order creation depend on the availability of email/WhatsApp delivery providers.
- Reuse one customer/admin identity and one database across the Website and Android app.

### 2.2 Personas and roles
| Role | Capabilities |
|---|---|
| Visitor | Browse public storefront and product pages, read policies, contact the business, start login/signup. |
| Customer | Verify account, manage account/addresses, browse catalogue, apply eligible coupons, checkout, pay, track orders, download permitted invoice, manage marketing consent. |
| Administrator | Access protected dashboard, manage products/offers/orders/customers/delivery, reconcile payments, record COD collection, manage Shiprocket, campaigns and notifications. |
| Operations worker/service | Process durable notification jobs, webhooks and scheduled campaign delivery under server configuration. |

### 2.3 Functional requirements
- Storefront: homepage showcase, category catalogue, product details, search, variants, image gallery and offers.
- Authentication: signup OTP, login, Google OAuth, password reset OTP, logout, CSRF and session lifecycle.
- Customer account: profile, phone update, saved addresses, marketing consent, order history and tracking.
- Checkout: server-side product/variant validation, quote, coupon rules, delivery charge, order creation, COD/Razorpay.
- Payments: server-created Razorpay order, signature verification, signed webhook processing and reconciliation.
- Fulfilment: admin-controlled Shiprocket order/shipment actions and authenticated tracking webhook.
- Admin: dashboard metrics, order status, COD collection, customer/order detail, products/images, email logs, delivery settings and invoices.
- Marketing: approved campaign calendar, priority and time windows, coupon validation, analytics, scheduled or explicit broadcasts, push/email/WhatsApp/Instagram integrations.
- Notifications: durable queue with retry/backoff and customer/admin delivery records.

### 2.4 Non-functional requirements
- HTTPS for public production traffic and webhook callbacks.
- Database and provider secrets remain backend-only.
- Strong JWT signing secret; no placeholder secret in production.
- Credentialed CORS limited to known website/app origins.
- CSRF validation on mutating browser session requests.
- Admin routes require server-side admin authorization; admin TOTP 2FA is mandatory.
- OTPs are short-lived, hashed and attempt-limited.
- Payment and coupon amounts are calculated by the backend, not trusted from the browser.
- Webhook signatures/tokens are verified before state changes.
- Notification failures retry independently of successful order persistence.
- All timestamps used for customer presentation should be interpreted/displayed consistently in Asia/Kolkata where the UI requires Indian local time.

## 3. Website UI Route Inventory

Routes are registered in `frontend/src/main.tsx`.

| Route | Screen / purpose |
|---|---|
| `/` | Home storefront |
| `/pickles` | Pickles category |
| `/pindi-vantalu` | Pindi Vantalu category |
| `/product/:id` | Product detail |
| `/login` | Login / Google login |
| `/forgot-password` | Password recovery start |
| `/verify-otp` | OTP verification |
| `/reset-password` | Password reset |
| `/password-success` | Reset success |
| `/cart` | Shopping cart |
| `/delivery` | Delivery details / address flow |
| `/checkout` | Checkout and payment |
| `/bulk-order` | Bulk/event order enquiry |
| `/privacy` | Privacy policy |
| `/terms` | Terms and conditions |
| `/refund-policy` | Refund policy |
| `/cancellation-policy` | Cancellation policy |
| `/account` | Customer account |
| `/success/:id` | Order success |
| `/orders/:id` | Order details |
| `/track` | Order tracking |
| `/admin` | Admin control center |
| `*` | Redirect to home |

Static legal PDFs are present under `frontend/public/legal/` for Cancellation and Refund, Privacy, Shipping and Delivery, and Terms and Conditions. The exact in-app policy presentation is implemented through the legal policy page component in `main.tsx`.

## 4. Design Rulebook

### 4.1 Current implementation
- React + TypeScript + Vite.
- React Router for client-side routes.
- Framer Motion for transitions and motion effects.
- Lucide icons.
- Premium catalogue components and dedicated checkout/order/account/admin components.
- CSS stylesheets are used alongside component-level styles.
- SEO component and sitemap/robots resources are present.
- Browser service worker at `frontend/public/sw.js` supports web push capability.

### 4.2 UX rules
- Keep product category, variant weight, current offer and regular price clear.
- Use INR formatting for monetary values.
- Respect server-provided price/discount/offer eligibility; UI calculations are display aids only.
- Checkout should clearly distinguish delivery charge, product offer savings, coupon discount and final payable amount.
- Do not mark an online order paid based only on the browser payment callback.
- Display explicit order/payment states and timestamps.
- Keep customer order/invoice information scoped to the authenticated account.
- Admin actions that affect money, order state or shipment creation should be explicit, auditable operations.
- Campaign copy/AI-generated content is a draft until approved by an administrator.
- Marketing broadcasts require explicit admin action and respect customer marketing consent.
- Preserve accessible labels, keyboard operation and mobile-responsive layouts when modifying UI.

### 4.3 Key frontend modules
- `frontend/src/main.tsx`: route tree, global session/API helpers, shared app context and large portions of application composition.
- `frontend/src/lib/api.ts`: credentialed API calls and CSRF handling.
- `frontend/src/lib/order.ts`, `currency.ts`, `dateTime.ts`, `storage.ts`: shared formatting and client utilities.
- `frontend/src/components/catalog/PremiumCatalog.tsx`: catalogue experience.
- `frontend/src/components/CampaignSuite.tsx`: campaign presentation/marketing surfaces.
- `frontend/src/components/checkout/`: address, steps, payment method and order summary.
- `frontend/src/components/orders/`: order header, status timeline and delivery information.
- `frontend/src/components/admin/WhatsAppAutomation.tsx`: admin WhatsApp automation panel.
- `frontend/src/pages/`: account, checkout, bulk order, tracking, order detail and OTP/password flows.

## 5. System Architecture

```text
Customer browser (website)                    Android app
        |                                           |
        | React + Vite                              | React + Vite + Capacitor
        |                                           |
        +------------------ HTTPS -----------------+
                            |
                            v
              https://api.ammahomepickles.in
                    FastAPI application
                            |
           +----------------+------------------+
           |                |                  |
           v                v                  v
        MongoDB          Payment             Provider APIs
      shared records     Razorpay       Resend / Evolution GO /
           |                              TextBee / Shiprocket /
           |                              Cloudinary / Firebase /
           |                              Instagram / AI / VAPID
           v
   Orders, users, products, settings,
   addresses, campaigns, jobs, logs
```

### 5.1 Repository boundaries
- This repository owns the Website storefront and the production FastAPI API source.
- The Android app repository owns the app UI/native wrapper and calls this Website API.
- Do not create a second production user/order database for the app.
- Do not deploy the Android repository's retained legacy backend as a parallel production API.

### 5.2 Backend implementation
- FastAPI application is defined in `backend/app/main.py`.
- MongoDB is accessed directly through PyMongo collections.
- Configuration is read from environment variables and `backend/.env` using python-dotenv.
- Public catalogue cache can use Redis; the code safely falls back to MongoDB if Redis is unavailable.
- Product image storage can use Cloudinary; local upload directory is also configured.
- PDF invoices are generated using ReportLab.
- Rate-limit/security middleware and notification processing are implemented in the backend.

## 6. Database Catalogue

### 6.1 Database
Default database name in backend source: `amma-home-pickles-app`. The database name can be overridden by `DATABASE_NAME`. Connection uses `MONGO_URI`.

### 6.2 Collections referenced in backend source
The following names are extracted from current `backend/app/main.py` database references. They are not a claim that every collection has a formal static schema.

| Collection | Purpose inferred from implementation |
|---|---|
| `users` | Customer/admin identity, password hash, role, phone, marketing consent, login and 2FA state |
| `products` | Product catalogue, category, images, variants/prices, stock, active/featured/home/gallery flags and offer metadata |
| `addresses` | Customer-owned saved delivery addresses |
| `orders` | Order number, customer reference, items, calculated totals, payment state, status, shipping and invoice data |
| `settings` | Delivery configuration and operational settings |
| `coupons` | Coupon code, eligibility, active window, limits and discount rules |
| `sessions` | Session lifecycle/revocation data |
| `signup_otps`, `password_otps` | OTP verification state, hashed values, attempts and expiry |
| `admin_auth_challenges` | Single-use admin 2FA challenge records |
| `rate_limits` | Request-rate counters |
| `security_events`, `security_alert_dedup` | Security event and alert deduplication records |
| `email_logs` | Transactional email activity |
| `notification_jobs` | Durable notification queue with retry state |
| `customer_notifications` | Customer-facing in-app notifications |
| `campaigns`, `campaign_events` | Campaign content, approval state, time windows and analytics |
| `festival_events` | Festival/event calendar records |
| `campaign_broadcast_schedules`, `campaign_email_schedules`, `campaign_email_deliveries` | Scheduled campaign delivery and delivery outcomes |
| `marketing_broadcasts`, `marketing_delivery_logs`, `marketing_message_jobs` | Marketing message jobs and delivery tracking |
| `android_push_tokens`, `android_push_deliveries` | Android FCM device tokens and delivery records |
| `push_subscriptions` | Browser Web Push subscriptions |
| `contacts` | Customer contact submissions |
| `event_orders` | Event/bulk order workflows |
| `whatsapp_inbound_messages`, `whatsapp_messages`, `whatsapp_sessions` | WhatsApp inbound/outbound and session records |

### 6.3 Data ownership and integrity
- The authenticated user owns their addresses and customer order views.
- Backend resolves product references and variant weights against active product records.
- Backend calculates discounts and delivery charges.
- Coupon usage and eligibility are enforced by the backend.
- Webhook handlers match provider identifiers to stored orders before updating state.
- Customer-facing MongoDB documents should pass through `clean_doc()` or a narrower response DTO; never expose raw credential-bearing documents.

### 6.4 Schema limitation
The backend uses direct MongoDB collection operations rather than a single versioned ODM schema catalogue. Pydantic request models and route handlers define the effective API validation contract. For a future formal schema pack, document each collection's required fields, indexes, ownership rules, lifecycle and migration/backfill steps from the actual write paths.

## 7. Authentication and Security

### 7.1 Customer authentication
- Email/password login.
- Google OAuth credential verification by the backend.
- Signup OTP request, resend and verification before account creation.
- Password recovery OTP and password reset.
- JWT-based authenticated session issued by the backend.
- Browser API calls use `credentials: "include"`.
- Browser mutation requests use `X-CSRF-Token`; CSRF token is held in sessionStorage by the frontend API helper.
- API includes `POST /api/auth/csrf/recover` to recover the CSRF token.

### 7.2 OTP security
Current source includes `backend/app/otp_security.py`:
- OTP attempt increments are atomic.
- Verification requires an unused, unexpired record.
- OTP consumption is atomic and one-time.
- Signup OTP source code sets a 10-minute expiry.
- Verification attempt limit is five attempts in the relevant OTP helper.

### 7.3 Administrator authentication
- Admin login uses password or Google authentication.
- Admin account is required to complete authenticator-based TOTP 2FA before an admin session is issued.
- Setup and challenge tokens are purpose-scoped temporary tokens.
- 2FA challenge records use a one-way challenge ID and are atomically consumed.
- Recovery codes are generated and stored as hashes; raw codes are shown once during setup.
- Admin endpoints use server-side `admin_user` authorization dependencies.

### 7.4 Response sanitization
Current `backend/app/main.py` imports `clean_doc` from `backend/app/response_sanitization.py` and applies it to many user/admin responses. The sanitizer recursively omits private credential fields, including password hashes, OTP hashes, session/CSRF hashes, tokens, TOTP secrets and recovery-code hashes.

**Security verification requirement:** code presence is confirmed in current main, but review every endpoint for raw collection output and verify deployed responses. Do not rely on a sanitizer alone where a response DTO or allow-list is safer.

### 7.5 Security controls
- Strong `JWT_SECRET` (source refuses placeholder/short secret).
- Rate limiting and security-event logging.
- Credentialed CORS with an explicit origin allow-list.
- Razorpay webhook HMAC signature verification.
- Shiprocket webhook token verification.
- Upload/provider credentials server-side only.
- OTP/session/2FA secrets excluded from response serialization.
- Avoid storing secrets in Git, frontend env files, build output or Android assets.

## 8. Complete API Catalogue

All paths below are rooted at `/api`. Methods and paths are extracted from route decorators in current `backend/app/main.py`. Authentication is route-specific; customer routes generally use the authenticated customer dependency, admin routes use admin authorization, and webhook routes use provider signature/token checks. Confirm request/response schemas in the handler before client changes.

### 8.1 Health
- `GET /api/health` — health status. A full current-source scan on 2026-12-23 found one route declaration for this path; the earlier duplicate-route note was incorrect and is superseded.

### 8.2 Authentication, OTP, session and consent
- `POST /api/auth/signup/request-otp`
- `POST /api/auth/signup/resend-otp`
- `POST /api/auth/signup/verify-otp`
- `POST /api/auth/login`
- `POST /api/auth/google`
- `POST /api/auth/admin/2fa/setup`
- `POST /api/auth/admin/2fa/enable`
- `POST /api/auth/admin/2fa/verify`
- `POST /api/auth/csrf/recover`
- `GET /api/auth/me`
- `PUT /api/auth/marketing-consent`
- `GET /api/auth/marketing-unsubscribe`
- `POST /api/auth/marketing-unsubscribe`
- `PUT /api/auth/phone`
- `POST /api/auth/logout`
- `POST /api/auth/forgot-password`
- `POST /api/auth/verify-otp`
- `POST /api/auth/reset-password`

### 8.3 Products and catalogue
- `GET /api/products`
- `GET /api/products/home-showcase`
- `GET /api/products/gallery`
- `GET /api/products/{pid}`
- `PUT /api/admin/products/bulk-offers`
- `POST /api/admin/products`
- `PUT /api/admin/products/{pid}`
- `PATCH /api/admin/products/{pid}/status`
- `POST /api/admin/products/{pid}/image`

### 8.4 Customer addresses
- `GET /api/addresses`
- `POST /api/addresses`
- `PUT /api/addresses/{aid}`
- `DELETE /api/addresses/{aid}`

### 8.5 Pricing, orders and payments
- `POST /api/pricing/quote`
- `POST /api/orders`
- `POST /api/orders/{oid}/verify-payment`
- `POST /api/orders/{oid}/reconcile-payment`
- `GET /api/orders/mine`
- `GET /api/orders/track/{tracking_id}`
- `GET /api/orders/{oid}`
- `GET /api/orders/{oid}/invoice`
- `GET /api/delivery-settings`
- `POST /api/webhooks/razorpay`

### 8.6 Admin operations
- `GET /api/admin/delivery-settings`
- `PUT /api/admin/delivery-settings`
- `GET /api/admin/stats`
- `GET /api/admin/orders`
- `POST /api/admin/orders/by-number/{order_number}/reconcile-payment`
- `GET /api/admin/orders/{oid}`
- `PUT /api/admin/orders/{oid}/status`
- `POST /api/admin/orders/{oid}/cod-collected`
- `GET /api/admin/customers`
- `GET /api/admin/customers/{cid}`
- `GET /api/admin/email-logs`
- `GET /api/admin/products`
- `GET /api/admin/collection/{collection}`
- `GET /api/admin/orders/{oid}/invoice`
- `GET /api/admin/contacts`

### 8.7 Shiprocket and tracking
- `POST /api/admin/orders/{oid}/shiprocket`
- `POST /api/admin/orders/{oid}/shiprocket/assign`
- `POST /api/admin/orders/{oid}/shiprocket/refresh`
- `POST /api/admin/orders/{oid}/shiprocket/cancel`
- `POST /api/webhooks/shiprocket`
- `POST /api/webhooks/tracking`

### 8.8 Contact
- `POST /api/contact`

### 8.9 Campaigns and coupons
- `GET /api/campaigns/active`
- `GET /api/campaigns/{campaign_id}/public`
- `GET /api/admin/campaigns`
- `POST /api/admin/campaigns`
- `PUT /api/admin/campaigns/{cid}`
- `POST /api/admin/campaigns/{cid}/approve`
- `DELETE /api/admin/campaigns/{cid}`
- `POST /api/campaigns/{cid}/event`
- `GET /api/admin/campaign-analytics`
- `POST /api/admin/campaigns/media`
- `POST /api/admin/marketing/ai-generate`
- `PUT /api/admin/campaigns/{cid}/email-schedule`
- `POST /api/admin/coupons`
- `GET /api/coupons/validate`
- `POST /api/admin/campaigns/broadcast`
- `POST /api/admin/campaigns/broadcast/schedule`
- `GET /api/admin/campaigns/broadcast/schedules`

### 8.10 Marketing operations
- `GET /api/admin/marketing/customers`
- `POST /api/admin/marketing/messages`
- `GET /api/admin/marketing/messages`
- `PUT /api/admin/marketing/messages/{job_id}/schedule`
- `DELETE /api/admin/marketing/messages/{job_id}`
- `GET /api/admin/marketing/push-diagnostics`
- `GET /api/admin/marketing/messages/{job_id}/deliveries`
- `POST /api/admin/marketing/sync-calendar`
- `POST /api/admin/marketing/ai-image`

### 8.11 Notifications and push
- `GET /api/notifications/mine`
- `POST /api/notifications/{notification_id}/read`
- `POST /api/notifications/read-all`
- `POST /api/push/android/register`
- `POST /api/push/android/unregister`
- `POST /api/push/subscribe`
- `POST /api/push/unsubscribe`

**Catalogue note:** 98 route decorator occurrences were found, including the duplicate health declaration. The route list above groups those declarations by functional area. A future OpenAPI export should be generated from the running app after confirming duplicate routes and response schemas.

## 9. Core Business Flows

### 9.1 Product and offer pricing
- Product variants are resolved from canonical product data.
- Active offer windows are interpreted with Asia/Kolkata handling for naive admin date inputs.
- The API returns a server-calculated quote with item lines, regular subtotal, current subtotal, discount and delivery.
- Client-provided price values are not trusted during order creation.

### 9.2 Order creation
- Authenticated customer submits product reference, weight, quantity, address and payment/coupon details.
- Backend re-reads product/variant data and computes current values.
- Backend validates coupon state, minimum subtotal, usage limits and active window.
- Backend resolves the selected address under the customer identity.
- Order is stored before asynchronous notifications are processed.

### 9.3 COD
- COD order remains pending collection until admin records COD collection.
- Admin collection action is `POST /api/admin/orders/{oid}/cod-collected`.
- COD status must not be represented as a failed Razorpay payment.

### 9.4 Razorpay
- Backend creates payment order using server-calculated amount.
- Customer completes Razorpay checkout.
- Backend verifies order/payment identifiers and checkout signature.
- Signed Razorpay webhook is independently verified and reconciled.
- Reconciliation endpoints support ambiguous callbacks/retries.
- Never rely on client callback success alone.

### 9.5 Shiprocket
- Shiprocket shipment creation is a manual admin action.
- Source explicitly prevents shipment creation for cancelled/payment_failed orders.
- Repeated creation checks for an existing shipment.
- Assign, refresh and cancel actions are admin routes.
- Webhook accepts configured token header and updates matching order/tracking state.

### 9.6 Notifications
- Order creation and payment verification queue notification jobs.
- Queue records have attempt count, status, next-attempt time and error metadata.
- Retry delay uses exponential backoff with a cap.
- Email/WhatsApp delivery failures should not undo a successfully persisted order.
- Marketing broadcasts are separate explicit admin actions and require consent where applicable.

## 10. Integrations

| Integration | Purpose | Configuration / secret handling |
|---|---|---|
| MongoDB | Business data store | `MONGO_URI`, `DATABASE_NAME`; backend only |
| Razorpay | Online checkout and webhook verification | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; backend only |
| Resend | OTP and transactional email | `RESEND_API_KEY`, `RESEND_FROM_EMAIL`; backend only |
| Shiprocket | Shipment creation, assignment and tracking | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_TOKEN`; backend only |
| Evolution GO | WhatsApp OTP/order messages and inbound webhook | `EVOLUTION_GO_API_URL`, `EVOLUTION_GO_API_KEY`, `EVOLUTION_GO_WEBHOOK_SECRET`; backend only |
| TextBee | SMS delivery | `TEXTBEE_API_KEY`, `TEXTBEE_BASE_URL`, `TEXTBEE_DEVICE_ID`; backend only |
| Google OAuth | Customer/admin Google sign-in | `GOOGLE_CLIENT_ID` on backend; public client ID on frontend |
| Cloudinary | Product/campaign media storage | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`; backend only |
| Firebase Cloud Messaging | Android push delivery | `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`; backend service account stays secret |
| Web Push | Browser push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; private key backend-only; public key exposed as frontend build variable |
| Instagram Graph/API | Campaign publishing/automation | `INSTAGRAM_PAGE_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ACCOUNT_ID`; backend only |
| AI provider | Campaign copy/image generation | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_IMAGE_MODEL`; backend only |
| Redis (optional) | Public catalogue cache | `REDIS_URL`; do not cache private customer data |

Optional integrations only operate when valid provider configuration and account permissions exist. Do not document a provider as operational merely because the code path exists.

## 11. Environment Configuration Catalogue

### 11.1 Backend variables found in current source
The current backend reads the following environment variable names. The deployment environment is authoritative for actual values; this document intentionally contains no secret values.

**Core:** `PORT`, `DATABASE_NAME`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_URL`, `BACKEND_URL`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `MOBILE_ACCESS_DAYS`, `SESSION_MAX_DAYS`, `OTP_HASH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_ALERT_EMAIL`.

**Database/cache:** `MONGO_MAX_POOL_SIZE`, `MONGO_MIN_POOL_SIZE`, `MONGO_WAIT_QUEUE_TIMEOUT_MS`, `REDIS_URL`, `CATALOG_CACHE_TTL_SECONDS`.

**Payments and delivery:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_TOKEN`.

**Messaging and email:** `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `EVOLUTION_GO_API_URL`, `EVOLUTION_GO_API_KEY`, `EVOLUTION_GO_WEBHOOK_SECRET`, `TEXTBEE_API_KEY`, `TEXTBEE_BASE_URL`, `TEXTBEE_DEVICE_ID`, `WHATSAPP_LOGO_PATH`.

**Media, AI and marketing:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_IMAGE_MODEL`, `FESTIVAL_CALENDAR_URL`, `INSTAGRAM_PAGE_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ACCOUNT_ID`, `CUSTOM_MARKETING_SCHEDULER_ENABLED`, `MARKETING_BROADCAST_SCHEDULER_ENABLED`, `MARKETING_EMAIL_DRY_RUN`, `MARKETING_EMAIL_SCHEDULER_ENABLED`, `MARKETING_UNSUBSCRIBE_BASE_URL`.

**Push and Firebase:** `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.

**Other:** `UPLOAD_DIR`, `ENVIRONMENT`, `ALLOW_HTTP_LOCAL`.

### 11.2 Frontend variables
From `frontend/.env.example`:
- `VITE_API_URL`
- `VITE_GOOGLE_CLIENT_ID`
- `VITE_RAZORPAY_KEY`
- `VITE_VAPID_PUBLIC_KEY`
- `VITE_WHATSAPP_ORDER_NUMBER`

Only public identifiers/configuration should use `VITE_*`. Never prefix secrets with `VITE_`.

### 11.3 Configuration documentation gap
The current `backend/.env.example` is incomplete relative to the variables read by `backend/app/main.py`; it mainly lists optional marketing, push, Evolution GO and operational settings. The separate `ENV-SETUP.md` lists core items such as MongoDB, JWT, admin, Razorpay, Resend and Shiprocket. Maintain one complete, non-secret `.env.example` synchronized with actual code reads.

## 12. Deployment and Operations

### 12.1 Known production topology from repository source
- Website origin is represented by `https://ammahomepickles.in` and `https://www.ammahomepickles.in`.
- Shared API origin is `https://api.ammahomepickles.in`.
- App origin `https://app.ammahomepickles.in` is included in API CORS configuration.
- Backend deploy workflow: `.github/workflows/deploy-voroa-backend.yml`.
- That workflow triggers a Voroa deployment hook when backend files or the workflow change on `main`.
- The hook is supplied through GitHub Actions secret `VOROA_DEPLOY_HOOK`; do not print or store its value in this document.
- Frontend package provides Vite build and preview scripts. No Website frontend deployment workflow was found in the current repository tree. Confirm the active frontend host/build settings in the hosting dashboard; do not infer the frontend host from the API workflow.

### 12.2 Backend deployment checklist
- Configure required backend environment variables in the hosting provider.
- Ensure MongoDB network access allows backend egress and database credentials are least-privilege.
- Set `FRONTEND_URL` to the canonical deployed website origin.
- Set `BACKEND_URL=https://api.ammahomepickles.in`.
- Verify JWT secret is strong and stable.
- Verify Razorpay webhook URL `/api/webhooks/razorpay` and webhook secret.
- Verify Shiprocket webhook URL `/api/webhooks/shiprocket` or `/api/webhooks/tracking` and configured token.
- Verify Resend domain/sender, Evolution GO, TextBee and Firebase provider configuration as enabled.
- Verify CORS origins for website, app and local development only as needed.
- Verify health endpoint, logs, queue processing and MongoDB connectivity.

### 12.3 Frontend build
From `frontend/`:
```powershell
npm install
npm run build
npm run preview
```
The build script runs `tsc -b && vite build`. Output is Vite's `dist/` directory. Frontend hosting must serve SPA routes with fallback to `index.html`, publish legal PDFs/sitemap/robots and provide the configured API URL and public OAuth/push variables.

### 12.4 Webhook endpoints
- Razorpay: `POST /api/webhooks/razorpay`
- Shiprocket: `POST /api/webhooks/shiprocket` and alias `POST /api/webhooks/tracking`

Use HTTPS and provider-side signature/token configuration. Test webhooks with provider test events before live use.

## 13. Testing and Quality Gates

### 13.1 Tests present in repository
- `backend/tests/test_admin_auth_challenges.py`
- `backend/tests/test_otp_security.py`
- `backend/tests/test_response_sanitization.py`
- Root operational/manual test scripts include `webhook_signature_test.py`, `notification_queue_test.py`, `notification_worker_test.py`, and `whatsapp_progress_test.py`.
- Frontend package currently defines `dev`, `build` and `preview`; it does not declare a frontend test or lint script.

### 13.2 Suggested backend checks
```powershell
python -m pip install -r backend/requirements.txt
python -m pytest backend/tests
python -m py_compile backend/app/main.py backend/app/response_sanitization.py backend/app/otp_security.py backend/app/admin_auth_challenges.py
```
Run commands from the repository root. Confirm pytest is available in the selected environment; it may need to be installed as a development dependency.

### 13.3 Required end-to-end test plan
**Customer:** browse, search, product detail, variant selection, cart, signup OTP, login, Google login, password reset, profile phone, address CRUD, marketing consent, logout/session expiry.

**Checkout/payment:** quote, current offers, invalid/expired coupon, delivery enabled/disabled, COD order, COD collection, Razorpay success, failure/cancel, duplicate callback, payment reconciliation, signed webhook.

**Orders/shipping:** order history ownership, order detail authorization, invoice PDF authorization, public tracking data minimization, Shiprocket create/assign/refresh/cancel, reject cancelled/payment_failed shipment, valid/invalid webhook token.

**Admin/security:** admin password login, first-time TOTP enrollment, subsequent TOTP login, invalid/expired/replayed challenge, recovery codes, non-admin access denied, sensitive response fields filtered, admin collection access restricted.

**Messaging/marketing:** notification queue enqueue, retry/backoff, duplicate suppression, email/WhatsApp delivery, marketing opt-in enforcement, campaign draft/approval/scheduling, coupon validation, campaign analytics, browser push and Android FCM registration.

## 14. Debugging Runbook

| Symptom | First checks |
|---|---|
| Website loads but API fails | Check `VITE_API_URL`, API health, browser network tab, backend logs and DNS/TLS for API origin. |
| Browser POST/PUT/DELETE returns 403 | Check CSRF token recovery, `X-CSRF-Token`, credentialed request and CORS origin. |
| Login/OTP not received | Check rate-limit/security events, Resend sender/domain, Evolution GO and TextBee configuration and provider logs. |
| Admin sign-in loops | Verify admin role, TOTP enabled state, temporary challenge expiry/consumption, cookie/CSRF and server time. |
| Product image missing | Check product image field, Cloudinary config/URL, upload response, public reachability and frontend image fallback. |
| Wrong price or discount | Inspect current product variant, offer start/end in IST, quote endpoint and server-side coupon checks. |
| COD shown as failed | Check `payment_method`, `payment_status` and order status separately; COD collection is an admin action. |
| Razorpay paid but order pending | Inspect stored Razorpay order ID, signature verification, webhook signature, event mapping and reconciliation endpoint. |
| Shiprocket not created | Confirm admin action was used, order is not cancelled/payment_failed, credentials/pickup location are valid and no shipment already exists. |
| Notifications delayed | Inspect `notification_jobs`, attempt count, next-attempt time, last error and worker logs. |
| Campaign not visible | Check approval status, start/end timestamps, priority and active-campaign endpoint. |
| Push not received | Check browser subscription or Android token, opt-in, Firebase/VAPID credentials and provider delivery diagnostics. |

## 15. Findings and Engineering Follow-up

1. **Duplicate health route:** two `@app.get("/api/health")` declarations exist in `backend/app/main.py`. Consolidate into one handler and add a route regression test.
2. **Environment example incomplete:** update `backend/.env.example` with all core variable names from code and docs, using blank placeholders only.
3. **Frontend deployment not evidenced by repository workflow:** confirm and document the actual website hosting provider, project name, build command, output directory, environment variables and custom-domain mapping from the hosting dashboard.
4. **Monolithic backend:** `backend/app/main.py` contains a large set of route handlers and background operations. Consider modular routers/services after tests exist; avoid risky broad refactoring before regression coverage.
5. **Monolithic frontend entry:** `frontend/src/main.tsx` contains route composition and substantial app logic. Extract route-level components/services incrementally with behavior tests.
6. **API contract generation:** produce and version an OpenAPI snapshot after route duplication is resolved; add request/response examples for app-consumed endpoints.
7. **Schema documentation:** add collection schema/index/ownership/lifecycle references and migration scripts. Do not assume MongoDB schema from frontend TypeScript types.
8. **Security review:** `clean_doc()` is imported and applied across many handlers, but perform a complete audit for raw collection responses, field allow-lists, IDOR and admin route dependencies.
9. **Queue operations:** document worker start/stop behavior, scheduler flags, retry limits, dead-letter/terminal state and operational monitoring.
10. **Source archive hygiene:** supplied marketing archive contains a backend `.env` file and backup material. Do not copy real values into docs or Git. Ensure `.env`, credentials, local backups and test dumps remain excluded from commits; rotate credentials if any real secret has been exposed outside trusted storage.

## 16. Source of Truth and Change Control

Priority order:
1. Current Website GitHub `main` source and workflows for Website behavior.
2. Current Website API handlers and tests for API/data/security behavior.
3. The app repository for app-client behavior and native integration.
4. This document for the consolidated Website architecture and operating model.
5. Older manuals, archives and chat summaries are historical references; reconcile them against current code before relying on them.

For every change:
- Update this document in the same reviewed commit/PR as route, schema, auth, integration or deployment changes.
- Record endpoint method/path, auth requirement, request/response changes and consuming clients.
- Record environment variable names and whether public or secret; never record values.
- Record collection/index/migration and data-backfill impacts.
- Record test command, result, date and commit SHA.
- Update deployment instructions whenever host, domain, build settings or provider workflow changes.
- Do not declare an integration production-ready until the live provider configuration and end-to-end flow have been tested.

**End of Website master engineering documentation.**


---

## 18. Security Audit Close-out Register — 2026-12-22

**Status: IN PROGRESS — NOT A SECURITY CERTIFICATION**

This register records only evidence checked during the 2026-12-22 repository review. It deliberately separates source/CI evidence from production and device validation.

### 18.1 Verified repository evidence
- Reviewed the current `main` source baseline: `dd69528539aaf33c2d0ac2afbdd44aed8a4f9134`.
- Backend startup rejects a missing/default or shorter-than-32-character `JWT_SECRET`.
- CORS uses an explicit origin list with credential support; review every production origin against the actual deployment and app requirements before changing it.
- The response sanitizer recursively removes a defined set of credential-like keys. It is defense-in-depth, not a replacement for endpoint-specific response DTOs/allow-lists.
- The main backend source contains one exact `/api/health` route declaration in the reviewed file.
- The initial API security PR #28 was superseded and closed. The current implementation was merged in PR #32 (see Section 19).
- PR #28's historical CI result is retained as audit history only; it is not the current review target.
- PR #28 and intermediate PRs #30/#31 are closed as superseded; PR #32 is merged. Production deployment evidence is recorded in Section 20.

### 18.2 Required before audit closure
1. Review all authentication, customer, admin, order, invoice, upload, payment and webhook handlers for authorization and response-field exposure.
2. Verify customer ownership boundaries with two separate test accounts and verify admin-only routes with non-admin credentials.
3. Exercise signup/login/Google/OTP/password-reset/logout/session-expiry and admin TOTP flows against a non-production test environment.
4. Verify Razorpay order creation, signature verification, webhook replay/idempotency and amount/order matching with provider test mode.
5. Verify COD remains pending until collection is explicitly recorded; verify Shiprocket state transitions and webhook authentication.
6. Verify production TLS, CORS origins, security headers, HSTS/proxy behavior and rate-limit behavior from the public API edge.
7. Verify MongoDB least-privilege access, network restrictions, backup integrity and a restore into an isolated test database.
8. Confirm notification queues, retries and provider failures do not corrupt order persistence.
9. Re-run regression tests after any code changes and record the exact tested commit.

### 18.3 Deployment and evidence boundaries
- No production deployment, provider-console change, database mutation, payment transaction or customer-data inspection was performed as part of this register.
- Do not mark the audit complete until the checks above are evidenced with test results and the deployed commit is confirmed.
- PR #32 is merged; production deployment was triggered successfully, but live edge/session behavior still requires external verification.
- Never put credentials, tokens, customer records or payment data in this document.


---

## 19. Security Review Update — 2026-12-23

**Status: MERGED — AUTOMATED TESTS PASSED; LIVE SECURITY VALIDATION PARTIAL**

- Current implementation was merged through [PR #32](https://github.com/ammahomefoods02/AmmaHomePickles_Website/pull/32).
- Merge commit: `6d6f628b8087d25e5406cd25b99817d2508c2dcd`.
- Before merge, Website security-contract workflow `51168017916` passed and full Backend security tests workflow `51168017908` passed.
- Post-merge Voroa backend deployment workflow `51168183777` completed successfully; post-merge security-contract workflow `51168183808` and full backend test workflow `51168183967` also passed.
- The implementation applies baseline response headers to normal and rate-limit responses and revokes active browser/native server-managed sessions before the password is changed. If session revocation fails, the password update is not performed.
- The current source scan found one `GET /api/health` declaration; the earlier duplicate-route statement was incorrect and is superseded.
- Earlier PRs #28, #30 and #31 are closed as superseded.
- The production deployment trigger succeeded, but direct verification of response headers through the public HTTPS/proxy edge and a real browser/native password-reset session-revocation test remains outstanding. Payment/webhook behavior, database restore and hosting controls are also not fully certified.

**Evidence boundary:** merge, deployment trigger and CI success do not constitute a complete production security certification. No live customer account, payment, database or provider configuration was changed.