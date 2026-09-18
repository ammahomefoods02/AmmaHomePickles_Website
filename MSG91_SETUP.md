# Amma Home Foods — MSG91 OTP integration

## What changed
- Signup now requires a valid Indian mobile number.
- Signup OTP is the same server-generated 6-digit OTP sent through both Resend email and MSG91 SMS.
- Signup resend sends a fresh OTP through both channels.
- Forgot-password OTP is sent through Resend email and, when the account has a phone number, through MSG91 SMS.
- Existing MongoDB OTP verification and password reset flow remain unchanged.
- MSG91 credentials are read only from backend environment variables. They are never placed in React/Vite code.

## Railway environment variables
Add these to the backend Railway service:

MSG91_AUTHKEY=your-msg91-authkey
MSG91_TEMPLATE_ID=your-msg91-otp-template-id

Do not put MSG91_AUTHKEY in the frontend `.env` or commit it to GitHub.

## MSG91 dashboard
The supplied screenshot shows the SMS Templates list is currently empty. Create/approve the OTP template in MSG91 first and copy its **MSG91 Template ID** into `MSG91_TEMPLATE_ID`. The template must match your approved DLT configuration.

The backend calls MSG91 V5 SendOTP with the existing 6-digit OTP and 10-minute expiry. MSG91 documents SendOTP for generating/sending OTPs and Verify OTP for verification. This integration keeps verification in the existing MongoDB flow so the same OTP can be used for the email and SMS channels.

## Deployment
1. Replace `backend/app/main.py` with `backend_main.py`.
2. Add the two Railway variables above.
3. Replace `frontend/src/main.tsx` with `frontend_main.tsx`.
4. Commit and push.
5. Wait for Railway + Cloudflare Pages deployments.
6. Test signup with a real test number: verify both email and SMS arrive and the same 6-digit code creates the account.
7. Test Forgot Password and confirm email + SMS arrive when the account has a phone number.

No MSG91 AuthKey or private token is included in these files.
