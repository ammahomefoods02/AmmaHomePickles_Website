# Sankranti 2027 Bulk Commerce — Implementation Contract

Status: implementation branch opened for the integrated feature. This document records the approved requirements and the repository findings that must be addressed before production release.

## Approved business rules

- Festival: Sankranti 2027.
- Ordering modes: (1) direct bulk checkout and (2) quote/enquiry workflow.
- Catalogue: all eligible products already in the MongoDB product catalogue, across every existing category. Do not copy products into a second catalogue.
- Product source of truth: existing products collection and current product/variant pricing.
- Payment policy: 100% payment must be captured and independently verified server-side before a production job can be released.
- Admin control: campaign configuration, catalogue eligibility, quantity tiers, enquiries, quotations, bulk orders, payments, production, packing, dispatch and reporting.
- Existing retail ordering, customer records, payments and shipment flows must remain unchanged.

## Repository audit findings

- `frontend/src/pages/BulkOrder.tsx` currently loads `GET /products` and attempts to call `GET /bulk-orders/settings` and `POST /bulk-orders`. The current backend `backend/app/main.py` does not define those bulk-order routes. The current page supports one product per enquiry, not a multi-line cart or paid checkout.
- `frontend/src/components/CampaignSuite.tsx` already provides campaign administration and a customer-facing campaign experience. Extend this rather than introducing a duplicate campaign system.
- Existing product records and media must be read dynamically. Campaign product selection should store product IDs and campaign overrides only; it must not duplicate or rewrite product records.
- Existing Razorpay integration must be reused only after tracing its current order creation, signature verification, webhook and idempotency contracts. Never trust a client-supplied payment status.

## Required implementation work

### 1. Campaign configuration
- Create/edit/publish/pause/close a Sankranti campaign.
- Campaign fields: title, slug, banner, description, booking window, delivery window, deadline, status, category/product eligibility, terms, packaging options and fulfilment notes.
- Default campaign must be a draft; never auto-publish.
- Campaign product selection queries the live product collection and includes active products from all categories.

### 2. Bulk catalogue and pricing
- Multi-product selection, variant/pack size, quantity and availability.
- Campaign-specific price overrides and quantity tiers stored separately from base product prices.
- Validate min/max quantity and production capacity server-side.
- Snapshot product name, SKU/ID, image URL, selected variant, base price, campaign price and quantity at quote/order creation so later catalogue edits do not mutate historical records.
- No fabricated stock or production capacity; admin must configure it.

### 3. Enquiry and quotation workflow
- Multi-line enquiries with contact, delivery address/PIN, requested date, quantities, packaging and notes.
- Unique enquiry reference, admin assignment, status history and audit timestamps.
- Admin can issue a dated quotation with line-level pricing, delivery/packaging charges, taxes if applicable, expiry and terms.
- Customer can accept or decline; accepted quotation can convert to a bulk order without re-entering data.
- Enquiry/quote submission must not create a paid order or production job.

### 4. Direct bulk checkout
- Multi-line cart with live server-side product/variant validation and price recalculation.
- Full-payment checkout only. No COD, partial advance or production release on payment-pending states.
- Reuse existing Razorpay integration after confirming the established API contract.
- Verify Razorpay payment signature/server-side payment status and idempotency before marking paid.
- Persist immutable order-line snapshots and payment references. Handle duplicate webhook deliveries safely.
- Failed, cancelled or pending payments must not enter production.

### 5. Admin operations
- Dedicated Festival & Bulk Orders section in the existing admin experience.
- Enquiry inbox, quote builder, bulk order detail, payment status, production schedule, capacity calendar, quality-check checklist, packing, partial dispatch batches, shipment/tracking and delivery completion.
- Status changes must be server-authorized and recorded in an append-only history.
- Bulk shipments must not be blindly assigned to Shiprocket: validate serviceability, dimensions, weight, pickup location and batch split first.

### 6. Notifications and reports
- Transactional customer notifications for enquiry received, quotation, payment confirmation, production updates, dispatch and delivery.
- Respect marketing consent for promotional messages; transactional updates must use the existing consent and notification policies.
- Dashboard totals distinguish enquiries, quoted value, paid revenue, refunds, production workload and delivered orders.

## Security and data integrity requirements

- Admin routes require existing `admin_user` authorization.
- Customer routes require authenticated customer identity where applicable; never accept a customer/user ID as proof of identity.
- Validate ObjectIds, quantities, prices, delivery data and campaign windows on the server.
- Use idempotency keys/unique payment references for checkout and webhook processing.
- Never store card data, Razorpay secrets or raw credentials in MongoDB or source code.
- Preserve existing collections and documents. New collections should be narrowly scoped (for example campaign bulk enquiries, quotations, orders, payment events and production jobs) and indexed for unique references and common admin filters.
- Do not alter existing retail order status semantics.

## Acceptance tests required before merge

1. All active database products across all categories appear without manually re-uploading or duplicating them.
2. Inactive products cannot be ordered; product/variant price tampering is rejected server-side.
3. Multi-line enquiry submits and appears in admin.
4. Admin quotation can be issued, customer can accept it, and conversion preserves all line items and snapshots.
5. Direct checkout supports multiple products and rejects invalid quantities/prices.
6. Payment pending/failed/cancelled never releases production.
7. Verified full payment releases production exactly once, including duplicate webhook/retry tests.
8. Production, QC, packing, partial dispatch and delivery transitions are permission-checked and audited.
9. Existing retail checkout, Razorpay, login, catalogue and Shiprocket flows pass regression tests.
10. Frontend build, backend tests, security-contract checks and deployment smoke tests pass.

## Release gates and owner actions

- Keep the campaign unpublished until product availability, prices, minimum quantities, packaging, delivery coverage, booking cutoff and production capacity are entered and reviewed by the business owner.
- Backend deployment remains a manual Voroa action by the repository owner.
- Verify the production API and website after deployment. Do not announce orders open until end-to-end test payment and admin fulfilment tests pass.
- No production database migration or live customer-order mutation is authorized by this planning document.
