# Trusted proxy configuration

The API uses the TCP peer address for rate limiting and security events by default.
It does not trust `CF-Connecting-IP` merely because the header is present.

## When the API is reached directly

Leave `TRUSTED_PROXY_CIDRS` unset. Voroa's direct connection address is then used.
This is the safe setting while the custom domain is DNS-only or while the immediate
proxy identity and forwarding behavior have not been verified.

## When Cloudflare proxying is enabled

Only after the API hostname is actually proxied through Cloudflare and direct-origin
access is restricted, configure `TRUSTED_PROXY_CIDRS` with the complete, current
Cloudflare IPv4 and IPv6 proxy ranges published in Cloudflare's official IP-ranges
documentation. Use comma-separated CIDRs. Do not copy ranges from an unofficial
source, use a broad catch-all range, or trust a range simply because it belongs to
a hosting provider.

The application accepts `CF-Connecting-IP` only when the immediate TCP peer is
inside one of those configured networks. If the peer is not trusted, the header is
ignored. Invalid CIDR entries do not expand trust.

## Voroa edge protection

Do not add Voroa edge ranges to `TRUSTED_PROXY_CIDRS` until Voroa confirms the
source ranges used for this custom-domain edge and its exact header behavior.
Voroa's dashboard documents a different `X-Forwarded-For` interpretation for its
default-subdomain DDoS edge (the visitor is the second-to-last entry); this code
does not infer or trust that chain. Configure a dedicated, verified parsing mode
only after the actual custom-domain path is confirmed.

## Deployment sequence

1. Keep the current direct-peer behavior while `api.ammahomepickles.in` is DNS-only.
2. Verify the intended proxy path, origin restriction, TLS, and health checks in a
   non-production/staging environment.
3. Update the environment variable from official provider ranges only after the
   edge is active and direct origin access is restricted.
4. Test rate limiting from multiple real client IPs and verify spoofed forwarding
   headers from direct requests do not change the recorded client IP.

No production environment variable or DNS record is changed by this repository
change.
