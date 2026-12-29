import re
from urllib.parse import urlsplit, urlunsplit


_MARKDOWN_IMAGE = re.compile(r"^!\[[^\]]*\]\((.+)\)$", re.DOTALL)


def normalize_product_image_url(value, api_base_url: str = "https://api.ammahomepickles.in"):
    """Return a browser-safe image URL from current or legacy product fields."""
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None

    markdown = _MARKDOWN_IMAGE.match(raw)
    if markdown:
        raw = markdown.group(1).strip().strip("<>")
    if raw.startswith("uploads/"):
        raw = "/" + raw

    base = str(api_base_url or "https://api.ammahomepickles.in").strip().rstrip("/")
    if raw.startswith("/uploads/"):
        return base + raw
    if raw.startswith("/") and not raw.startswith("//"):
        return raw

    try:
        parts = urlsplit(raw)
    except ValueError:
        return None
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        return None

    host = parts.hostname.lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0"} and parts.path.startswith("/uploads/"):
        base_parts = urlsplit(base)
        return urlunsplit((
            base_parts.scheme or "https",
            base_parts.netloc,
            parts.path,
            parts.query,
            parts.fragment,
        ))
    if parts.scheme == "http":
        if host in {"api.ammahomepickles.in", "www.ammahomepickles.in", "ammahomepickles.in"}:
            return urlunsplit(("https", parts.netloc, parts.path, parts.query, parts.fragment))
        # Android production builds disallow cleartext HTTP image requests.
        # Unknown insecure hosts are omitted so the UI can show its safe fallback.
        return None
    return raw


def normalize_product_images(values, api_base_url: str = "https://api.ammahomepickles.in") -> list[str]:
    """Normalize a product's image list or legacy single-image field."""
    if isinstance(values, str):
        candidates = [values]
    elif isinstance(values, (list, tuple)):
        candidates = list(values)
    else:
        candidates = []
    normalized = []
    seen = set()
    for value in candidates:
        url = normalize_product_image_url(value, api_base_url)
        if url and url not in seen:
            normalized.append(url)
            seen.add(url)
    return normalized
