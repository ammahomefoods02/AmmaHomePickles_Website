# Amma Home Foods — Security & Notification Queue

This release adds: 

- durable MongoDB-backed notification jobs with retry/backoff
- WhatsApp/email order confirmations processed outside the checkout request
- admin order email alerts sent to `ADMIN_ALERT_EMAIL` (default `ammahomefoods02@gmail.com`)
- admin Google Authenticator/TOTP 2FA for password and Google OAuth admin login
- one-time admin recovery codes
- MongoDB-backed rate limiting for authentication, OTP, checkout and payment-verification endpoints
- security event logging and deduplicated email alerts for suspicious activity and rate-limit abuse
- additional MongoDB indexes and bounded connection-pool settings

## Required environment variables

Set these on the backend deployment (Render), not in the frontend:

```text
ADMIN_ALERT_EMAIL=ammahomefoods02@gmail.com
MONGO_MAX_POOL_SIZE=50
MONGO_MIN_POOL_SIZE=5
MONGO_WAIT_QUEUE_TIMEOUT_MS=5000
NOTIFICATION_MAX_ATTEMPTS=8
```

The admin TOTP secret is generated per admin account and stored in MongoDB. No TOTP secret is placed in the frontend or environment variables.

## First admin login

1. Open `/login` and sign in with the admin password or the configured Google account.
2. The site displays an Authenticator QR code.
3. Scan it with Google Authenticator (or another TOTP-compatible authenticator).
4. Enter the current 6-digit code.
5. Save the eight one-time recovery codes displayed after setup.
6. Continue to the Admin dashboard.

## Subsequent admin logins

Password/Google authentication is followed by a 6-digit authenticator code before an admin JWT is issued.

## Notification behavior

Customer checkout now saves the order first and queues customer/admin notifications. If Evolution GO or Resend is unavailable, the order remains successful and the notification job retries with exponential backoff. Duplicate confirmation jobs are deduplicated and the customer WhatsApp sender is idempotent.

For online payments, the customer/admin notification jobs are queued only after backend payment verification or the successful Razorpay webhook marks the order as paid.

## Important

After deployment, rotate any production API credentials that were ever exposed in screenshots, pasted logs, source archives, or chat messages. Keep all production secrets only in the backend deployment environment.
