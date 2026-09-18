# Amma Home Foods — Evolution Go WhatsApp Integration

## What changed

The backend now sends WhatsApp messages through Evolution Go instead of Meta Graph API, and signup/forgot-password OTPs no longer use MSG91. Email OTP delivery through Resend remains enabled.

Existing order, payment, Shiprocket, MongoDB, Google login, admin, and email logic is preserved.

## Railway environment variables

Add these variables to the Amma Home Foods backend service:

EVOLUTION_GO_API_URL=https://YOUR-EVOLUTION-GO-RAILWAY-DOMAIN
EVOLUTION_GO_API_KEY=YOUR-EVOLUTION-GO-INSTANCE-TOKEN

IMPORTANT: EVOLUTION_GO_API_KEY must be the **instance token** for the connected Evolution Go instance, not the GLOBAL_API_KEY used by the Evolution Go Manager/admin routes.

Do not commit either value to GitHub.

You can remove these old variables from the backend service if they are no longer used:
- MSG91_AUTHKEY
- MSG91_TEMPLATE_ID
- WHATSAPP_ACCESS_TOKEN
- WHATSAPP_PHONE_NUMBER_ID
- WHATSAPP_API_VERSION

## Evolution Go API

The backend calls:

POST {EVOLUTION_GO_API_URL}/send/text

with:

Header: apikey: {EVOLUTION_GO_API_KEY}
Body: {"number":"91XXXXXXXXXX","text":"..."}

Evolution Go's current API documents `/send/text` as the text-message endpoint and uses the instance token in the `apikey` header.

## Deploy

1. Replace `backend/app/main.py` with the supplied file.
2. Add the two Evolution Go environment variables to Railway.
3. Push the backend commit to GitHub.
4. Wait for Railway deployment to become healthy.
5. Test signup OTP and forgot-password OTP.
6. Place a test COD order and verify the WhatsApp order confirmation.

## Safety

Never paste the Evolution Go API key/token into chat, screenshots, GitHub, or source code.
