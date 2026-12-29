from urllib.parse import urlsplit

DEFAULT_HOME_CONTENT = {
    "enabled": True,
    "carousel_enabled": True,
    "offers_enabled": True,
    "new_arrivals_enabled": True,
    "new_arrivals_title": "Just Arrived",
    "slides": [{
        "id": "welcome-banner",
        "type": "banner",
        "enabled": True,
        "image_url": "https://www.ammahomepickles.in/assets/hero-pickles-BoanxIPh.jpg",
        "badge": "Loved by home-food lovers",
        "title": "Homemade taste, beautifully packed.",
        "subtitle": "Authentic Telangana flavours prepared with care.",
        "cta_text": "Explore Pickles",
        "target_path": "/pickles",
    }],
}


def normalize_home_content(payload):
    if not isinstance(payload, dict):
        raise ValueError("Invalid Home content.")
    defaults = DEFAULT_HOME_CONTENT
    title = str(payload.get("new_arrivals_title", defaults["new_arrivals_title"]) or "").strip()
    if len(title) > 60:
        raise ValueError("New Arrivals heading must be 60 characters or fewer.")
    raw_slides = payload.get("slides", defaults["slides"])
    if not isinstance(raw_slides, list) or len(raw_slides) > 12:
        raise ValueError("Home content can contain up to 12 slides.")
    slides = []
    for index, raw in enumerate(raw_slides):
        if not isinstance(raw, dict):
            raise ValueError("Each Home slide must be an object.")
        slide_type = str(raw.get("type") or "banner").strip().lower()
        if slide_type not in {"banner", "offer"}:
            raise ValueError("Invalid Home slide type.")
        target = str(raw.get("target_path") or "/pickles").strip()
        if (not target.startswith("/") or target.startswith("//") or "\\" in target
                or any(ord(char) < 32 for char in target)):
            raise ValueError("Home slide links must be local application paths.")
        image_url = str(raw.get("image_url") or "").strip()
        if image_url:
            try:
                parts = urlsplit(image_url)
                valid_image_url = (
                    parts.scheme == "https" and bool(parts.hostname)
                    and not parts.username and not parts.password and not parts.port
                )
            except ValueError:
                valid_image_url = False
            if not valid_image_url:
                raise ValueError("Home slide images must use a valid HTTPS URL.")
        fields = {
            "id": str(raw.get("id") or f"home-slide-{index + 1}")[:80],
            "type": slide_type,
            "enabled": bool(raw.get("enabled", True)),
            "image_url": image_url[:2048],
            "badge": str(raw.get("badge") or "")[:60],
            "title": str(raw.get("title") or "")[:90],
            "subtitle": str(raw.get("subtitle") or "")[:180],
            "cta_text": str(raw.get("cta_text") or "")[:32],
            "target_path": target[:300],
        }
        slides.append(fields)
    return {
        "enabled": payload.get("enabled", defaults["enabled"]) is True,
        "carousel_enabled": payload.get("carousel_enabled", defaults["carousel_enabled"]) is True,
        "offers_enabled": payload.get("offers_enabled", defaults["offers_enabled"]) is True,
        "new_arrivals_enabled": payload.get("new_arrivals_enabled", defaults["new_arrivals_enabled"]) is True,
        "new_arrivals_title": title or defaults["new_arrivals_title"],
        "slides": slides,
    }
