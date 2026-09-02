# Amma Home Foods — Complete Full-Stack Store

React + Vite + TypeScript storefront with FastAPI + MongoDB backend, Razorpay/COD payments, Resend email + PDF invoices, Shiprocket shipping/webhooks, WhatsApp notifications, and a professional admin control center.

## What's included

### Customer storefront
- Home showcase + database-driven gallery
- Pickles and Pindi Vantalu catalogue
- Search, product details, variants and cart
- Login/signup
- Saved addresses
- COD and Razorpay checkout
- Customer order history
- Customer order details and authenticated PDF invoice download
- Public order tracking

### Admin control center
- Live dashboard with automatic refresh
- Total/today orders, revenue, customers and payment metrics
- Status counters for Pending, Confirmed, Processing, Packed, Ready to Ship, Shipped, Out for Delivery, Delivered, Cancelled, Payment Failed and Returned
- Order search and status filters
- Full MongoDB-backed order drawer
- Customer account details and customer order history
- COD payment collection control
- Razorpay order/payment IDs and status
- Email activity with sent/failed state and timestamps
- Authenticated invoice PDF download
- Shiprocket create/refresh/cancel controls
- Product create, image upload, activate/deactivate and delete
- Gallery/home showcase controls

### Backend integrations
- MongoDB
- JWT authentication + admin role protection
- Razorpay payment verification + webhook
- Resend email logging
- ReportLab invoice PDF
- Shiprocket shipment + tracking webhook
- Optional WhatsApp Cloud API notifications

## Run locally

### Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```

### Frontend
Open a second terminal:
```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

If your terminal is already inside `frontend`, **do not run `cd frontend` again**.

Open `http://localhost:5173/`.

API health: `http://localhost:8000/api/health`

## Admin
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`. On backend startup, the admin account is created if it does not already exist.

## Webhooks
Configure these production webhook URLs:

- Razorpay: `/api/webhooks/razorpay`
- Shiprocket: `/api/webhooks/shiprocket`

Use HTTPS in production.

## Security
The uploaded project previously contained credentials. They were deliberately removed from this deliverable. Rotate any credentials that were exposed before using production services. Never commit `.env` files to GitHub.

See `ENV-SETUP.md` for the exact environment layout.
