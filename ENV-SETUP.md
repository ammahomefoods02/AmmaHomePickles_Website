# Environment setup — Amma Home Foods

## Backend: `backend/.env`

Create it from `backend/.env.example`:

```powershell
cd backend
copy .env.example .env
```

Fill these values with **new/rotated credentials**:

- `MONGO_URI` — MongoDB Atlas connection string
- `DATABASE_NAME` — `amma-home-pickles-app`
- `JWT_SECRET` — long random secret
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — admin login
- `FRONTEND_URL` — local `http://localhost:5173` or production frontend URL
- `BACKEND_URL` — local `http://localhost:8000` or production API URL
- `GOOGLE_CLIENT_ID` — optional Google OAuth client ID
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `SHIPROCKET_EMAIL`
- `SHIPROCKET_PASSWORD`
- `SHIPROCKET_PICKUP_LOCATION`
- `SHIPROCKET_WEBHOOK_TOKEN`
- `WHATSAPP_ACCESS_TOKEN` — optional
- `WHATSAPP_PHONE_NUMBER_ID` — optional
- `WHATSAPP_API_VERSION`

## Frontend: `frontend/.env`

```env
VITE_API_URL=http://localhost:8000/api
VITE_GOOGLE_CLIENT_ID=
VITE_RAZORPAY_KEY=
```

The frontend does **not** receive MongoDB, Razorpay secret, Resend, Shiprocket, or WhatsApp secrets. Those stay only in the backend environment.

## MongoDB Atlas network access

The application stores orders in MongoDB through the backend. The frontend does not connect directly to MongoDB.

For local development, MongoDB Atlas must allow the public IP of the machine/server running the FastAPI backend. For production, allow the backend server's outbound IP(s) according to your hosting provider. Do not put a MongoDB URI in frontend `.env`.
