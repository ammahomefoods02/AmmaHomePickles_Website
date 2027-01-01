import os, io, hmac, hashlib, secrets, re, base64, json
import threading
import time
import html
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from typing import Optional, Any
from urllib.parse import urlsplit
import jwt, requests, razorpay
from fastapi import FastAPI, APIRouter, Body, Depends, HTTPException, UploadFile, File, Header, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse, HTMLResponse
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, EmailStr, Field
from typing import Literal
from pymongo import MongoClient, ASCENDING, DESCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError
from passlib.context import CryptContext
from dotenv import load_dotenv
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw, ImageFont, ImageOps
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
import cloudinary
import cloudinary.uploader
import pyotp
import qrcode
from app.response_sanitization import clean_doc
from app.public_tracking import public_tracking_payload
from app.order_identifiers import generate_order_number
from app.admin_auth_challenges import challenge_record_id, challenge_is_active, consume_challenge
from app.otp_security import increment_otp_attempt, consume_otp
from app.proxy_client_ip import resolve_client_ip
from app.session_security import revoke_user_sessions
from app.mobile_session_policy import mobile_session_role, mobile_session_is_valid
from app.coupon_schedule import coupon_schedule_error
from app.product_images import normalize_product_images
from app.money_utils import round_rupees, rupees_to_paise
from app.rate_limiting import should_bypass_rate_limit
from app.datetime_utils import as_utc_datetime
from app.password_reset_delivery import issue_password_reset_otp, PasswordResetEmailDeliveryError
from app.home_content import DEFAULT_HOME_CONTENT, normalize_home_content

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
load_dotenv(ENV_FILE)

PORT=int(os.getenv("PORT","8000"))
DB_NAME=os.getenv("DATABASE_NAME","amma-home-pickles-app")
MONGO_URI=os.getenv("MONGO_URI","")
JWT_SECRET=os.getenv("JWT_SECRET","CHANGE_ME")
FRONTEND_URL=os.getenv("FRONTEND_URL","http://localhost:5173")
BACKEND_URL=os.getenv("BACKEND_URL","https://api.ammahomepickles.in").rstrip("/")
IS_PRODUCTION = BACKEND_URL.startswith("https://") and os.getenv("ENVIRONMENT", "production").lower() != "development"

# Permanent product-image storage using Cloudinary.
def clean_product_doc(document: dict):
    """Normalize legacy image fields before exposing a product to either client."""
    if not isinstance(document, dict):
        return clean_doc(document)
    normalized = dict(document)
    images = normalize_product_images(normalized.get("images"), BACKEND_URL)
    if not images:
        images = normalize_product_images(normalized.get("image"), BACKEND_URL)
    normalized["images"] = images
    if images:
        normalized["image"] = images[0]
    elif "image" in normalized:
        normalized["image"] = None
    return clean_doc(normalized)


cloudinary.config(
    cloud_name=os.getenv("CLOUDINARY_CLOUD_NAME","").strip(),
    api_key=os.getenv("CLOUDINARY_API_KEY","").strip(),
    api_secret=os.getenv("CLOUDINARY_API_SECRET","").strip(),
    secure=True,
)
UPLOAD_DIR=Path(os.getenv("UPLOAD_DIR","uploads")); UPLOAD_DIR.mkdir(exist_ok=True)
pwd=CryptContext(schemes=["bcrypt"], deprecated="auto")
client=MongoClient(
    MONGO_URI,
    serverSelectionTimeoutMS=15000,
    connectTimeoutMS=10000,
    maxPoolSize=int(os.getenv("MONGO_MAX_POOL_SIZE", "50")),
    minPoolSize=int(os.getenv("MONGO_MIN_POOL_SIZE", "5")),
    waitQueueTimeoutMS=int(os.getenv("MONGO_WAIT_QUEUE_TIMEOUT_MS", "5000")),
) if MONGO_URI else None
db=client[DB_NAME] if client else None
if not MONGO_URI:
    raise RuntimeError("MONGO_URI is missing. Check backend/.env")
if not JWT_SECRET or JWT_SECRET == "CHANGE_ME" or len(JWT_SECRET) < 32:
    raise RuntimeError("Set a strong, unique JWT_SECRET of at least 32 characters in backend/.env or the deployment environment")

# Optional Redis cache: public catalogue responses only. If Redis is unavailable,
# requests safely fall back to MongoDB. Never use these helpers for private data.
REDIS_URL = os.getenv("REDIS_URL", "").strip()
CATALOG_CACHE_TTL_SECONDS = max(15, min(int(os.getenv("CATALOG_CACHE_TTL_SECONDS", "60")), 300))
_catalog_redis = None
if REDIS_URL:
    try:
        import redis as _redis
        _catalog_redis = _redis.Redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=1, socket_timeout=1)
        _catalog_redis.ping()
    except Exception as exc:
        _catalog_redis = None
        print("PUBLIC CATALOG REDIS DISABLED:", type(exc).__name__)

def _public_catalog_cache_get(key: str):
    if _catalog_redis is None:
        return None
    try:
        value = _catalog_redis.get("ahf:public-catalog:" + key)
        return json.loads(value) if value else None
    except Exception:
        return None

def _public_catalog_cache_set(key: str, value):
    if _catalog_redis is None:
        return
    try:
        _catalog_redis.setex("ahf:public-catalog:" + key, CATALOG_CACHE_TTL_SECONDS, json.dumps(jsonable_encoder(value), separators=(",", ":")))
    except Exception:
        pass

from app.security_config import build_cors_origins

# Interactive API documentation is disabled in production by default.
# Set API_DOCS_ENABLED=true only when there is an operational need to expose it.
API_DOCS_ENABLED = os.getenv("API_DOCS_ENABLED", "false").strip().lower() == "true"
DOCS_ENABLED = (not IS_PRODUCTION) or API_DOCS_ENABLED
app=FastAPI(
    title="Amma Home Foods API",
    version="5.0.0",
    docs_url="/docs" if DOCS_ENABLED else None,
    redoc_url="/redoc" if DOCS_ENABLED else None,
    openapi_url="/openapi.json" if DOCS_ENABLED else None,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=build_cors_origins(FRONTEND_URL, IS_PRODUCTION),
    allow_credentials=True,
    allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Requested-With"],
)

def _public_catalog_cache_invalidate():
    """Clear only public catalogue cache entries after product changes."""
    if _catalog_redis is None:
        return
    try:
        keys = list(_catalog_redis.scan_iter(
            match="ahf:public-catalog:*", count=100
        ))
        if keys:
            _catalog_redis.delete(*keys)
    except Exception as exc:
        print("PUBLIC CATALOG CACHE INVALIDATION ERROR:", str(exc))
@app.middleware("http")
async def security_rate_limit_middleware(request: Request, call_next):
    try:
        apply_rate_limit(request)
    except HTTPException as exc:
        if exc.status_code == 429:
            security_event(
                "rate_limit_exceeded",
                request,
                f"Rate limit exceeded for {request.url.path}",
                "critical",
                f"ratelimit:{request_ip(request)}:{request.url.path}",
            )
            from fastapi.responses import JSONResponse
            return apply_security_response_headers(JSONResponse(
                status_code=429,
                content={"detail": exc.detail},
            ))
        raise

    response = await call_next(request)
    return apply_security_response_headers(response)

def apply_security_response_headers(response: Response) -> Response:
    """Apply baseline browser security headers to API responses."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if IS_PRODUCTION:
        response.headers.setdefault("Strict-Transport-Security", "max-age=15552000")
    return response


def now(): return datetime.now(timezone.utc)


def parse_offer_datetime(value):
    """Parse an offer timestamp; naive admin dates are interpreted as India local time."""
    if not value:
        return None
    try:
        raw = str(value).strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def product_offer_is_live(product, at=None):
    if not product or not bool(product.get("offer_active")):
        return False
    at = at or now()
    starts = parse_offer_datetime(product.get("offer_start_at"))
    ends = parse_offer_datetime(product.get("offer_end_at"))
    if starts and at < starts:
        return False
    if ends and at > ends:
        return False
    return True


def product_catalog_variants(product):
    """Prefer the product's canonical `prices` list, while preserving offer metadata."""
    existing = {str(v.get("weight")): v for v in (product or {}).get("variants", []) if v.get("weight")}
    source = (product or {}).get("prices") or []
    if isinstance(source, dict):
        source = [{"weight": k, "price": v} for k, v in source.items()]
    if isinstance(source, list) and source:
        result = []
        seen = set()
        for row in source:
            weight = str(row.get("weight") or "").strip()
            if not weight or weight in seen:
                continue
            seen.add(weight)
            old = existing.get(weight, {})
            result.append({**old, "weight": weight, "price": float(row.get("price", old.get("price", 0)) or 0), "regular_price": float(old.get("regular_price", 0) or 0)})
        return result
    return list((product or {}).get("variants", []))


def variant_price_snapshot(product, variant, at=None):
    """Return server-authoritative regular/sale pricing for one product weight."""
    base = max(0.0, float(variant.get("price", 0) or 0))
    reference = max(0.0, float(variant.get("regular_price", 0) or 0))
    live = product_offer_is_live(product, at)
    # Only advertise/apply a discount when the configured reference price is higher.
    valid_offer = live and reference > base
    if product.get("offer_active") and reference > 0 and not live:
        effective = reference
    elif valid_offer:
        effective = base
    else:
        effective = base
        reference = base
    return {
        "price": round(effective, 2),
        "regular_price": round(reference if valid_offer or (product.get("offer_active") and reference > base) else effective, 2),
        "offer_applied": bool(valid_offer),
        "discount": round(max(0.0, reference - effective), 2) if valid_offer else 0.0,
        "discount_percent": round((reference - effective) * 100 / reference) if valid_offer and reference else 0,
        "offer_label": str(product.get("offer_label") or "Festival Offer") if valid_offer else "",
    }


IST = ZoneInfo("Asia/Kolkata")

def now_ist_text(value=None):
    """
    Convert a UTC datetime to India Standard Time for display.
    MongoDB continues storing timezone-aware UTC datetimes.
    """
    if value is None:
        value = now()

    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except Exception:
            return str(value)

    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)

        return value.astimezone(IST).strftime(
            "%d %b %Y, %I:%M:%S %p IST"
        )

    return str(value)
def oid(s): return str(s)

def token_for(user):
    return jwt.encode({"sub":str(user["_id"]), "role":user.get("role","customer"), "exp":datetime.now(timezone.utc)+timedelta(minutes=int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES","10080")))}, JWT_SECRET, algorithm="HS256")

SESSION_COOKIE_NAME = "__Host-ahf_session" if IS_PRODUCTION else "ahf_session"
SESSION_IDLE_MINUTES = 10080  # Keep browser sessions across app/browser restarts; absolute expiry remains SESSION_MAX_DAYS.
SESSION_MAX_DAYS = int(os.getenv("SESSION_MAX_DAYS", "7"))
MOBILE_ACCESS_DAYS = max(1, min(int(os.getenv("MOBILE_ACCESS_DAYS", "7")), 7))
MOBILE_APP_ORIGINS = {"https://localhost", "capacitor://localhost"}
ALLOWED_AUTH_ORIGINS = {FRONTEND_URL.rstrip("/"), "https://ammahomepickles.in", "https://www.ammahomepickles.in", "https://ammahomepickles-website.pages.dev", "https://app.ammahomepickles.in", "https://api.ammahomepickles.in", "http://localhost:5173", "https://localhost", "capacitor://localhost"}


def _hash_secret(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _create_server_session(user_id: str, role: str, csrf_token: str) -> tuple[str, datetime]:
    """Store only hashes of the opaque session and CSRF secrets in MongoDB."""
    raw_token = secrets.token_urlsafe(48)
    created = now()
    expires = created + timedelta(days=SESSION_MAX_DAYS)
    db.sessions.insert_one({
        "user_id": str(user_id), "role": role, "token_hash": _hash_secret(raw_token),
        "csrf_hash": _hash_secret(csrf_token), "csrf_hashes": [_hash_secret(csrf_token)], "created_at": created,
        "last_activity_at": created, "expires_at": expires, "revoked_at": None,
    })
    return raw_token, expires


def _require_allowed_auth_origin(request: Request):
    origin = request.headers.get("origin")
    if not origin or origin.rstrip("/") not in ALLOWED_AUTH_ORIGINS:
        raise HTTPException(403, "Request origin is not allowed.")


def _issue_mobile_access_token(user: dict) -> str:
    """Issue a revocable bearer token for a customer or a 2FA-verified admin."""
    role = mobile_session_role(user)
    if role is None:
        raise ValueError("A valid customer or 2FA-enabled administrator is required.")
    created = now()
    # Administrator bearer sessions are deliberately shorter than customer
    # sessions because they can modify products, orders and customer records.
    expires = created + (
        timedelta(hours=12) if role == "admin"
        else timedelta(days=MOBILE_ACCESS_DAYS)
    )
    token = jwt.encode({
        "sub": str(user["_id"]),
        "role": role,
        "purpose": "mobile_access",
        "aud": "amma-home-foods-android",
        "iss": "amma-home-foods-api",
        "jti": secrets.token_urlsafe(24),
        "iat": created,
        "exp": expires,
    }, JWT_SECRET, algorithm="HS256")
    db.sessions.insert_one({
        "user_id": str(user["_id"]),
        "role": role,
        "token_hash": _hash_secret(token),
        "mobile_bearer": True,
        "created_at": created,
        "last_activity_at": created,
        "expires_at": expires,
        "revoked_at": None,
    })
    return token


def _issue_login_session(
    response: Response,
    user: dict,
    request: Optional[Request] = None,
) -> dict:
    """Create a browser session and, for native app origins, a revocable bearer session."""
    csrf_token = secrets.token_urlsafe(32)
    raw_token, expires = _create_server_session(str(user["_id"]), user.get("role", "customer"), csrf_token)
    _set_session_cookie(response, raw_token, expires)
    result = {"user": clean_doc(user), "csrf_token": csrf_token}
    origin = (request.headers.get("origin", "") if request else "").rstrip("/")
    if origin in MOBILE_APP_ORIGINS and mobile_session_role(user):
        # Admin tokens are only eligible after the existing 2FA setup/verify
        # endpoints have marked admin_2fa_enabled and completed verification.
        result["access_token"] = _issue_mobile_access_token(user)
    return result


def _set_session_cookie(response, token: str, expires: datetime):
    production = IS_PRODUCTION
    response.set_cookie(
        key=SESSION_COOKIE_NAME, value=token, httponly=True, secure=production,
        samesite="lax", path="/", expires=expires,
    )


def temporary_token_for(user, purpose: str, minutes: int = 10):
    payload = {
        "sub": str(user["_id"]),
        "role": user.get("role", "customer"),
        "purpose": purpose,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=minutes),
    }
    if purpose == "admin_2fa_challenge":
        # Store only a hash of the challenge ID. Multiple browser logins can
        # have independent challenges, and each challenge can be consumed once.
        jti = secrets.token_urlsafe(32)
        expires_at = now() + timedelta(minutes=minutes)
        db.admin_auth_challenges.insert_one({
            "_id": challenge_record_id(jti),
            "user_id": str(user["_id"]),
            "expires_at": expires_at,
            "created_at": now(),
        })
        payload["jti"] = jti
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")

def decode_temporary_token(token: str, purpose: str):
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        if payload.get("purpose") != purpose:
            raise ValueError("wrong purpose")
        return payload
    except Exception:
        raise HTTPException(401, "Invalid or expired security session")


def marketing_unsubscribe_token_for(user) -> str:
    """Issue a signed, time-limited token for one customer's marketing opt-out."""
    # Preserve the stored address exactly so the unsubscribe token is bound to
    # the current account email even if legacy records contain mixed case.
    email = str(user.get("email") or "").strip()
    if not email:
        raise ValueError("Customer email is missing")
    return jwt.encode({
        "sub": str(user["_id"]),
        "role": "customer",
        "email": email,
        "purpose": "marketing_unsubscribe",
        "exp": now() + timedelta(days=30),
    }, JWT_SECRET, algorithm="HS256")


def validate_marketing_cta_url(value: str) -> Optional[str]:
    """Return a canonical approved shop URL, or None for an unsafe destination."""
    raw = str(value or "").strip()
    if not raw or any(ord(ch) < 32 for ch in raw) or "\\" in raw:
        return None
    try:
        # Only local absolute paths are accepted as relative links; reject //host/path.
        if raw.startswith("/"):
            if raw.startswith("//"):
                return None
            parsed = urlsplit(raw)
            if parsed.scheme or parsed.netloc or not parsed.path.startswith("/"):
                return None
            return "https://www.ammahomepickles.in" + raw
        parsed = urlsplit(raw)
        if parsed.scheme.lower() != "https" or parsed.hostname not in {
            "ammahomepickles.in", "www.ammahomepickles.in"
        }:
            return None
        if parsed.username or parsed.password or parsed.port not in (None, 443):
            return None
        return raw
    except ValueError:
        return None

def auth(request: Request, authorization: Optional[str] = Header(None)):
    # Native Android/iOS requests use a scoped bearer token because WebView
    # cookie policies can prevent the website's cross-site session cookie.
    if authorization and authorization.startswith("Bearer "):
        bearer = authorization[7:].strip()
        if bearer:
            try:
                payload = jwt.decode(
                    bearer,
                    JWT_SECRET,
                    algorithms=["HS256"],
                    audience="amma-home-foods-android",
                    issuer="amma-home-foods-api",
                )
            except Exception:
                if IS_PRODUCTION:
                    raise HTTPException(401, "Invalid or expired mobile session")
            else:
                token_role = str(payload.get("role") or "").lower()
                if payload.get("purpose") != "mobile_access" or token_role not in {"customer", "admin"}:
                    raise HTTPException(401, "Invalid mobile session")
                try:
                    mobile_session = db.sessions.find_one({
                        "token_hash": _hash_secret(bearer),
                        "mobile_bearer": True,
                        "role": token_role,
                        "revoked_at": None,
                        "expires_at": {"$gt": now()},
                    })
                    user_id = __import__("bson").ObjectId(payload["sub"])
                except Exception:
                    mobile_session = None
                    user_id = None
                if not mobile_session or user_id is None:
                    raise HTTPException(401, "Mobile session has expired or signed out")
                user = db.users.find_one({"_id": user_id})
                if not user or not mobile_session_is_valid(
                    token_role,
                    mobile_session.get("role"),
                    user.get("role"),
                    user.get("admin_2fa_enabled"),
                ):
                    raise HTTPException(401, "Mobile account or security policy no longer permits this session")
                db.sessions.update_one(
                    {"_id": mobile_session["_id"], "revoked_at": None},
                    {"$set": {"last_activity_at": now()}},
                )
                return user

    raw_session = request.cookies.get(SESSION_COOKIE_NAME) or request.cookies.get("ahf_session")
    if raw_session:
        try:
            session = db.sessions.find_one({
                "token_hash": _hash_secret(raw_session), "revoked_at": None,
                "expires_at": {"$gt": now()},
                "last_activity_at": {"$gt": now() - timedelta(minutes=SESSION_IDLE_MINUTES)},
            })
            if not session:
                raise HTTPException(401, "Session expired. Please sign in again.")
            origin = request.headers.get("origin")
            if request.method not in {"GET", "HEAD", "OPTIONS"}:
                if not origin or origin.rstrip("/") not in ALLOWED_AUTH_ORIGINS:
                    raise HTTPException(403, "Request origin is not allowed.")
                csrf = request.headers.get("x-csrf-token", "")
                candidate_hash = _hash_secret(csrf) if csrf else ""
                stored_hashes = session.get("csrf_hashes")
                if isinstance(stored_hashes, list) and stored_hashes:
                    stored_hashes = list(stored_hashes)
                else:
                    # Backward compatibility for sessions created before csrf_hashes existed.
                    legacy_hash = session.get("csrf_hash", "")
                    stored_hashes = [legacy_hash] if legacy_hash else []
                if not csrf or not any(
                    isinstance(stored_hash, str)
                    and stored_hash
                    and hmac.compare_digest(candidate_hash, stored_hash)
                    for stored_hash in stored_hashes
                ):
                    raise HTTPException(403, "Security check failed. Recover your session or sign in again.")
            db.sessions.update_one({"_id": session["_id"], "revoked_at": None}, {"$set": {"last_activity_at": now()}})
            u = db.users.find_one({"_id": __import__("bson").ObjectId(session["user_id"])})
            if not u:
                db.sessions.update_one({"_id": session["_id"]}, {"$set": {"revoked_at": now()}})
                raise HTTPException(401, "Account not found")
            # Legacy customer records created before role assignment can still have a
            # valid server session whose role was defaulted to customer at login.
            # Backfill only a missing role, only for a customer-role session, and
            # never for the configured administrator account.
            configured_admin = str(os.getenv("ADMIN_EMAIL", "")).strip().lower()
            account_email = str(u.get("email") or "").strip().lower()
            if not u.get("role") and session.get("role") == "customer" and account_email != configured_admin and not u.get("admin_2fa_enabled") and not u.get("admin_2fa_secret"):
                db.users.update_one({"_id": u["_id"], "$or": [{"role": {"$exists": False}}, {"role": None}, {"role": ""}]}, {"$set": {"role": "customer", "role_migrated_at": now()}})
                u = db.users.find_one({"_id": u["_id"]}) or u
            return u
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(401, "Invalid or expired session")
    # Temporary compatibility for local development only; production never accepts browser Bearer tokens.
    if not IS_PRODUCTION and authorization and authorization.startswith("Bearer "):
        try:
            p = jwt.decode(authorization[7:], JWT_SECRET, algorithms=["HS256"])
            if p.get("purpose"):
                raise HTTPException(401, "Invalid or expired session")
            u = db.users.find_one({"_id": __import__("bson").ObjectId(p["sub"])})
            if not u:
                raise HTTPException(401, "Account not found")
            return u
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(401, "Invalid or expired session")
    raise HTTPException(401, "Login required")

def admin_user(request: Request, u=Depends(auth)):
    if u.get("role")!="admin":
        security_event("admin_access_denied", request, f"Non-admin account attempted admin access: {u.get('email','unknown')}", "critical", f"admin-denied:{request_ip(request)}:{u.get('_id','unknown')}")
        raise HTTPException(403,"Admin access denied")
    return u

class Login(BaseModel):
    email:str
    password:str
class GoogleLogin(BaseModel): credential:str
class Address(BaseModel):
    label:str="Home"; name:str; phone:str; address:str; city:str; state:str="Telangana"; pincode:str
class ProductIn(BaseModel):
    name:str; subtitle:str=""; description:str=""; category:str
    images:list[str]=[]; variants:list[dict]=[]
    tags:list[str]=[]; isVeg:bool=True; rating:float=0; reviews:int=0
    is_active:bool=True; featured:bool=False; show_home:bool=False; show_gallery:bool=False; gallery_order:int=0
class OrderItem(BaseModel):
    product_id:str; weight:str; quantity:int=Field(ge=1); price:float
class OrderIn(BaseModel):
    items:list[OrderItem]; address_id:Optional[str]=None; shipping:Optional[dict]=None
    payment_method:str="cod"; notes:str=""; coupon_code:Optional[str]=None
class StatusIn(BaseModel): status:str
class ContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str = Field(default="", max_length=20)
    message: str = Field(min_length=1, max_length=2000)

@app.get("/api/health")
def health():
    db.command("ping")
    return {"ok":True,"service":"Amma Home Foods API","database":DB_NAME}

# ---------- AUTH ----------


class Signup(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: str = Field(min_length=10, max_length=15)
    password: str = Field(min_length=8, max_length=72)
    marketing_opt_in: bool = False



class Login(BaseModel):
    email: str
    password: str


class GoogleLogin(BaseModel):
    credential: str


class SignupOTPVerify(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: str = Field(min_length=10, max_length=15)
    password: str = Field(min_length=8, max_length=72)
    otp: str


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    email: EmailStr
    otp: str
    password: str = Field(min_length=8, max_length=72)


class Address(BaseModel):
    label: str = "Home"
    name: str
    phone: str = ""
    address: str
    # Structured fields are optional for compatibility with existing website
    # addresses that store the complete delivery line in "address".
    house: str = ""
    street: str = ""
    city: str
    state: str = "Telangana"
    pincode: str
    landmark: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    is_default: bool = False


class ProductIn(BaseModel):
    name: str
    subtitle: str = ""
    description: str = ""
    category: str
    images: list[str] = []
    variants: list[dict] = []
    prices: list[dict] = []
    offer_active: bool = False
    offer_start_at: Optional[str] = None
    offer_end_at: Optional[str] = None
    offer_label: str = "Dasara Offer"
    tags: list[str] = []
    isVeg: bool = True
    rating: float = 0
    reviews: int = 0
    is_active: bool = True
    featured: bool = False
    show_home: bool = False
    show_gallery: bool = False
    gallery_order: int = 0


class OrderItem(BaseModel):
    product_id: str
    weight: str
    quantity: int = Field(ge=1)
    price: float


class OrderIn(BaseModel):
    items: list[OrderItem]
    address_id: Optional[str] = None
    shipping: Optional[dict] = None
    payment_method: Literal["cod", "razorpay"] = "cod"
    notes: str = ""
    coupon_code: Optional[str] = None
    is_bulk_order: bool = False
    bulk_campaign_id: Optional[str] = None


class PricingQuoteItem(BaseModel):
    product_id: str
    weight: str
    quantity: int = Field(ge=1)


class PricingQuoteIn(BaseModel):
    items: list[PricingQuoteItem]


class BulkOfferProductIn(BaseModel):
    product_id: str
    offer_active: bool = False
    offer_start_at: Optional[str] = None
    offer_end_at: Optional[str] = None
    offer_label: str = "Dasara Offer"
    variants: list[dict] = Field(default_factory=list)


class BulkOfferIn(BaseModel):
    products: list[BulkOfferProductIn]


class StatusIn(BaseModel):
    status: str


class ContactIn(BaseModel):
    name: str
    email: EmailStr
    phone: str = ""
    message: str



# =========================================================
# EMAIL HELPER
# =========================================================

# =========================================================
# EVOLUTION GO WHATSAPP
# =========================================================

def normalize_indian_mobile(phone: str) -> str:
    """Normalize an Indian mobile number to digits with the +91 country code omitted."""
    digits = re.sub(r"\D", "", str(phone or ""))
    if digits.startswith("91") and len(digits) == 12:
        return digits
    if len(digits) == 10 and digits[0] in "6789":
        return "91" + digits
    return ""


def otp_digest(email: str, otp: str) -> str:
    """Keyed OTP digest; a database leak alone must not reveal live OTP values."""
    secret = os.getenv("OTP_HASH_SECRET", JWT_SECRET).encode("utf-8")
    payload = f"{str(email).strip().lower()}:{str(otp).strip()}".encode("utf-8")
    return hmac.new(secret, payload, hashlib.sha256).hexdigest()


def send_textbee_sms(phone: str, message: str) -> bool:
    """Queue an SMS through TextBee. True means accepted by TextBee, not handset delivery."""
    api_key = os.getenv("TEXTBEE_API_KEY", "").strip()
    if not api_key:
        print("TEXTBEE SMS: TEXTBEE_API_KEY is not configured")
        return False
    mobile = normalize_indian_mobile(phone)
    if not mobile:
        print("TEXTBEE SMS: invalid Indian mobile number")
        return False
    base_url = os.getenv("TEXTBEE_BASE_URL", "https://api.textbee.dev/api/v1").strip().rstrip("/")
    payload = {"recipients": [f"+{mobile}"], "message": str(message)[:4000]}
    device_id = os.getenv("TEXTBEE_DEVICE_ID", "").strip()
    if device_id:
        payload["deviceId"] = device_id
    try:
        response = requests.post(
            f"{base_url}/gateway/send-sms",
            headers={"x-api-key": api_key, "Content-Type": "application/json"},
            json=payload,
            timeout=20,
        )
        if not response.ok:
            print("TEXTBEE SMS ERROR:", {"status_code": response.status_code})
            return False
        body = response.json() if response.content else {}
        data = body.get("data", {}) if isinstance(body, dict) else {}
        accepted = data.get("success", True) is not False
        if accepted:
            print("TEXTBEE SMS accepted", {"batch_id": data.get("smsBatchId", ""), "recipient_count": data.get("recipientCount", 1)})
        return bool(accepted)
    except Exception as exc:
        print("TEXTBEE SMS ERROR:", type(exc).__name__)
        return False


def send_order_sms(order: dict, status: str = "confirmed") -> bool:
    phone = str(order.get("phone") or order.get("customer_phone") or "").strip()
    if not phone:
        return False
    number = str(order.get("order_number") or order.get("order_id") or "").strip()
    total = order.get("total", 0)
    track = whatsapp_track_url(order)
    message = f"Amma Home Foods: Order {number} — {str(status).replace('_', ' ').title()}. Total ₹{float(total or 0):,.2f}. Track: {track}"
    return send_textbee_sms(phone, message)


def _evolution_go_request(path: str, phone: str, payload: dict) -> bool:
    """Call Evolution Go using the connected instance token."""
    base_url = os.getenv("EVOLUTION_GO_API_URL", "").strip().rstrip("/")
    api_key = os.getenv("EVOLUTION_GO_API_KEY", "").strip()

    if not base_url or not api_key:
        print("EVOLUTION GO ERROR: EVOLUTION_GO_API_URL or EVOLUTION_GO_API_KEY is missing")
        return False

    mobile = normalize_indian_mobile(phone)
    if not mobile:
        print("EVOLUTION GO ERROR: invalid Indian mobile number")
        return False

    body = dict(payload)
    body["number"] = mobile

    try:
        response = requests.post(
            f"{base_url}{path}",
            headers={
                "apikey": api_key,
                "Content-Type": "application/json",
            },
            json=body,
            timeout=30,
        )

        print(
            f"EVOLUTION GO WhatsApp {path} status={response.status_code} "
            f"content_type={response.headers.get('content-type', '')}"
        )

        if response.status_code >= 400:
            # Provider bodies can include device/recipient details. Never log raw
            # response payloads, request URLs, API keys, or webhook tokens.
            print("EVOLUTION GO WhatsApp send rejected", {"status_code": response.status_code})
            return False

        return True

    except requests.RequestException as e:
        print("EVOLUTION GO WhatsApp network error:", type(e).__name__)
        return False
    except Exception as e:
        print("EVOLUTION GO WhatsApp error:", type(e).__name__)
        return False


def send_evolution_text(phone: str, text: str) -> bool:
    """Send a WhatsApp text through Evolution Go."""
    return _evolution_go_request(
        "/send/text",
        phone,
        {"text": str(text)},
    )


def send_evolution_document(
    phone: str,
    document_bytes: bytes,
    filename: str,
    caption: str = "",
) -> bool:
    """Send a document through Evolution Go using base64 media."""
    payload = {
        "type": "document",
        "url": base64.b64encode(document_bytes).decode("ascii"),
        "filename": filename,
    }

    if caption:
        payload["caption"] = caption

    return _evolution_go_request(
        "/send/media",
        phone,
        payload,
    )


def send_evolution_image_url(phone: str, image_url: str, caption: str = "") -> bool:
    """Fetch a Cloudinary image safely and send it as a WhatsApp image caption."""
    url = str(image_url or "").strip()
    allowed_hosts = {"res.cloudinary.com", "cloudinary.com"}
    if not url or len(url) > 2048:
        return False

    # Validate each URL, including every redirect target. Never let requests follow
    # redirects automatically to an untrusted host.
    def trusted_url(candidate: str) -> bool:
        try:
            parsed = urlsplit(candidate)
            return (
                parsed.scheme == "https"
                and parsed.hostname in allowed_hosts
                and not parsed.username
                and not parsed.password
                and not parsed.port
            )
        except (TypeError, ValueError):
            return False

    if not trusted_url(url):
        return False

    response = None
    try:
        for _ in range(4):
            response = requests.get(
                url, timeout=(5, 15), stream=True, allow_redirects=False
            )
            if response.is_redirect or response.is_permanent_redirect:
                location = response.headers.get("location")
                response.close()
                response = None
                if not location:
                    return False
                from urllib.parse import urljoin
                url = urljoin(url, location)
                if not trusted_url(url):
                    return False
                continue
            response.raise_for_status()
            break
        else:
            return False

        content_type = str(response.headers.get("content-type", "")).split(";", 1)[0].strip().lower()
        if content_type not in {"image/jpeg", "image/png", "image/webp", "image/gif"}:
            return False

        content_length = response.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > 8 * 1024 * 1024:
                    return False
            except ValueError:
                return False

        chunks = []
        size = 0
        for chunk in response.iter_content(65536):
            if not chunk:
                continue
            size += len(chunk)
            if size > 8 * 1024 * 1024:
                print("EVOLUTION GO image rejected: larger than 8 MB")
                return False
            chunks.append(chunk)

        image_bytes = b"".join(chunks)
        if not image_bytes:
            return False

        # Verify that the payload is actually a decodable image, not just a spoofed
        # Content-Type header. Pillow is already a project dependency.
        try:
            with Image.open(io.BytesIO(image_bytes)) as image:
                image.verify()
        except Exception:
            return False

        payload = {"type": "image", "url": base64.b64encode(image_bytes).decode("ascii")}
        if caption:
            payload["caption"] = str(caption)[:1024]
        return _evolution_go_request("/send/media", phone, payload)
    except requests.RequestException as exc:
        print("EVOLUTION GO image download error:", type(exc).__name__)
        return False
    except Exception as exc:
        print("EVOLUTION GO image send error:", type(exc).__name__)
        return False
    finally:
        if response is not None:
            response.close()


def whatsapp_track_url(order) -> str:
    order_number = str(order.get("order_number", "")).strip()
    return (
        "https://ammahomepickles.in/track"
        + (f"?order={order_number}" if order_number else "")
    )



def _whatsapp_font(size: int, bold: bool = False):
    """Load a Unicode font for the generated WhatsApp image."""
    candidates = [
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/lato/Lato-Bold.ttf" if bold else "/usr/share/fonts/truetype/lato/Lato-Regular.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _fit_text(draw, text, font, max_width):
    """Return text wrapped to fit a pixel width."""
    text = str(text or "")
    words = text.split()
    if not words:
        return [""]
    lines, current = [], ""
    for word in words:
        candidate = word if not current else current + " " + word
        if draw.textbbox((0, 0), candidate, font=font)[2] <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            # Break a single very long token safely.
            if draw.textbbox((0, 0), word, font=font)[2] > max_width:
                chunk = ""
                for ch in word:
                    test = chunk + ch
                    if draw.textbbox((0, 0), test, font=font)[2] <= max_width:
                        chunk = test
                    else:
                        if chunk:
                            lines.append(chunk)
                        chunk = ch
                current = chunk
            else:
                current = word
    if current:
        lines.append(current)
    return lines


def _rounded(draw, xy, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)



def _fetch_brand_logo_image():
    """
    Load the WhatsApp logo from the backend path first.
    Fallback to the public website logo only if the backend file is unavailable.
    """
    candidates = [
        Path(WHATSAPP_LOGO_PATH),
        Path(__file__).resolve().parent / "logo.jpg",
        Path(__file__).resolve().parent / "logo.png",
        UPLOAD_DIR / "logo.jpg",
        UPLOAD_DIR / "logo.png",
    ]

    for path in candidates:
        try:
            if path.exists() and path.is_file():
                return Image.open(path).convert("RGBA")
        except Exception as e:
            print("WHATSAPP LOCAL LOGO ERROR:", str(e))

    try:
        r = requests.get(BRAND_LOGO_URL, timeout=10)
        r.raise_for_status()
        return Image.open(io.BytesIO(r.content)).convert("RGBA")
    except Exception as e:
        print("WHATSAPP LOGO FETCH ERROR:", str(e))
        return None

def _fetch_order_product_image(order):
    """Try to use the first ordered product image as the decorative food image."""
    try:
        for item in order.get("items") or []:
            pid = item.get("product_id")
            if not pid:
                continue
            try:
                product = db.products.find_one(
                    {"_id": __import__("bson").ObjectId(str(pid))}
                )
            except Exception:
                product = None

            for image_url in (product or {}).get("images") or []:
                image_url = str(image_url).strip()
                if not image_url:
                    continue

                if image_url.startswith("/"):
                    image_url = BACKEND_URL.rstrip("/") + image_url
                elif image_url.startswith("uploads/"):
                    image_url = BACKEND_URL.rstrip("/") + "/" + image_url

                if image_url.startswith(("http://", "https://")):
                    r = requests.get(image_url, timeout=8)
                    r.raise_for_status()
                    return Image.open(io.BytesIO(r.content)).convert("RGBA")
    except Exception as e:
        print("WHATSAPP PRODUCT IMAGE FETCH ERROR:", str(e))
    return None


def _whatsapp_font(size: int, bold: bool = False, italic: bool = False):
    """Load a Unicode font for the generated WhatsApp image."""
    candidates = []
    if italic:
        candidates += [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
            "/usr/share/fonts/truetype/lato/Lato-Italic.ttf",
        ]
    elif bold:
        candidates += [
            "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/lato/Lato-Bold.ttf",
        ]
    else:
        candidates += [
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/lato/Lato-Regular.ttf",
        ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            pass
    return ImageFont.load_default()


def _fit_text(draw, text, font, max_width):
    """Wrap text to a pixel width without overflowing the WhatsApp card."""
    text = str(text or "")
    words = text.split()
    if not words:
        return [""]
    lines, current = [], ""
    for word in words:
        candidate = word if not current else current + " " + word
        if draw.textbbox((0, 0), candidate, font=font)[2] <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            if draw.textbbox((0, 0), word, font=font)[2] > max_width:
                chunk = ""
                for ch in word:
                    test = chunk + ch
                    if draw.textbbox((0, 0), test, font=font)[2] <= max_width:
                        chunk = test
                    else:
                        if chunk:
                            lines.append(chunk)
                        chunk = ch
                current = chunk
            else:
                current = word
    if current:
        lines.append(current)
    return lines


def _rounded(draw, xy, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def _leaf(draw, x, y, scale=1.0, flip=False, fill=(44, 139, 83)):
    """Small decorative leaf used to reproduce the green botanical border."""
    w, h = int(74 * scale), int(28 * scale)
    if flip:
        x1, x2 = x, x - w
    else:
        x1, x2 = x, x + w
    draw.ellipse((min(x1, x2), y-h, max(x1, x2), y+h), fill=fill)
    draw.line((x, y, x2, y), fill=(28, 103, 63), width=max(2, int(3*scale)))


def _paste_contain(base, image, box):
    """Paste an RGBA image inside box while preserving aspect ratio."""
    if image is None:
        return
    x1, y1, x2, y2 = box
    target_w, target_h = x2-x1, y2-y1
    image = image.copy()
    image.thumbnail((target_w, target_h), Image.Resampling.LANCZOS)
    x = x1 + (target_w-image.width)//2
    y = y1 + (target_h-image.height)//2
    if image.mode == "RGBA":
        base.paste(image, (x, y), image)
    else:
        base.paste(image, (x, y))


def whatsapp_track_url(order) -> str:
    order_number = str(order.get("order_number", "")).strip()
    return (
        "https://ammahomepickles.in/track"
        + (f"?order={order_number}" if order_number else "")
    )


def _order_payment_label(order):
    payment_method = str(order.get("payment_method", "cod")).strip().lower()
    if payment_method == "razorpay":
        return "Online Payment"
    if payment_method == "cod":
        return "Cash on Delivery"
    return payment_method.replace("_", " ").title()


def whatsapp_confirmation_image(order) -> bytes:
    """
    Render the SUPPLIED WhatsApp artwork as the actual master template.

    The template is the user's supplied design, not a newly drawn approximation.
    Only backend-driven fields are replaced:
      - customer name
      - order ID
      - payment method
      - order total
      - order status
      - tracking URL

    The PDF generator functions are intentionally untouched.
    """
    template_path = (
        Path(__file__).resolve().parent
        / "assets"
        / "whatsapp_order_confirmation_template.png"
    )

    if not template_path.exists():
        raise RuntimeError(
            f"WhatsApp template missing: {template_path}. "
            "Deploy backend/app/assets/whatsapp_order_confirmation_template.png"
        )

    im = Image.open(template_path).convert("RGB")
    draw = ImageDraw.Draw(im)

    W, H = im.size

    # The supplied artwork is 1024x1280. Keep those exact dimensions.
    # Colors are sampled from the supplied artwork so the overlays disappear
    # into the original UI instead of creating a new design.
    cream = (250, 249, 239)
    pale_green = (232, 244, 217)
    green = (0, 103, 61)
    white = (255, 255, 255)
    dark = (17, 34, 27)
    link_green = (0, 126, 63)

    name = str(
        order.get("customer_name")
        or (order.get("shipping") or {}).get("name")
        or "Customer"
    ).strip()

    order_number = str(order.get("order_number", "")).strip()
    payment_label = _order_payment_label(order)
    total = float(order.get("total", 0) or 0)
    track_url = whatsapp_track_url(order)

    # ---------------------------------------------------------------
    # LOGO — backend logo path FIRST, exactly as requested.
    # ---------------------------------------------------------------
    logo = _fetch_brand_logo_image()
    if logo:
        # The supplied UI has the complete brand logo in this area.
        # Replace only that logo block; the rest of the artwork stays pixel
        # identical to the supplied template.
        draw.rectangle((232, 18, 425, 190), fill=cream)
        logo = logo.copy()
        logo.thumbnail((190, 170), Image.Resampling.LANCZOS)
        lx = 329 - logo.width // 2
        ly = 103 - logo.height // 2

        if logo.mode == "RGBA":
            im.paste(logo, (lx, ly), logo)
        else:
            im.paste(logo, (lx, ly))

        draw = ImageDraw.Draw(im)

    # ---------------------------------------------------------------
    # CUSTOMER NAME
    # Keep the original "Hello ...!" line and replace only its dynamic text.
    # ---------------------------------------------------------------
    draw.rectangle((178, 393, 425, 427), fill=cream)
    body_bold = _whatsapp_font(21, True)

    # Fit long customer names without changing the UI.
    name_font = body_bold
    if draw.textbbox((0, 0), f"Hello {name}! 👋", font=name_font)[2] > 245:
        name_font = _whatsapp_font(18, True)

    draw.text(
        (183, 398),
        f"Hello {name}! 👋",
        fill=dark,
        font=name_font,
    )

    # ---------------------------------------------------------------
    # ORDER DETAILS — replace values only; labels/design remain untouched.
    # ---------------------------------------------------------------
    # The original value column is x≈335..625.
    draw.rectangle((334, 557, 632, 682), fill=pale_green)

    value_font = _whatsapp_font(17, False)
    status_font = _whatsapp_font(17, False)
    value_x = 358

    values = [
        (563, order_number),
        (595, payment_label),
        (627, f"₹{total:,.2f}"),
    ]

    for y, value in values:
        text = str(value)
        font = value_font

        # Keep long order IDs/payment labels inside the original card.
        if draw.textbbox((0, 0), text, font=font)[2] > 260:
            font = _whatsapp_font(14, False)

        draw.text((value_x, y), text, fill=dark, font=font)

    # Status: the original green check icon remains in the supplied artwork.
    draw.text(
        (400, 659),
        "Order Placed",
        fill=green,
        font=status_font,
    )

    # ---------------------------------------------------------------
    # TRACKING URL — replace only the URL inside the existing green pill.
    # ---------------------------------------------------------------
    draw.rectangle((238, 790, 824, 821), fill=link_green)

    track_font = _whatsapp_font(13, False)
    if draw.textbbox((0, 0), track_url, font=track_font)[2] > 545:
        track_font = _whatsapp_font(11, False)

    draw.text(
        (251, 797),
        track_url,
        fill=white,
        font=track_font,
    )

    # Repaint the right arrow that was temporarily covered by the URL area.
    draw.text(
        (826, 794),
        "›",
        fill=white,
        font=_whatsapp_font(25, False),
    )

    # ---------------------------------------------------------------
    # Output: exact template dimensions, JPEG suitable for WhatsApp.
    # ---------------------------------------------------------------
    out = io.BytesIO()
    im.save(
        out,
        format="JPEG",
        quality=97,
        optimize=True,
        progressive=True,
    )
    return out.getvalue()

def whatsapp_order_confirmation_caption(order) -> str:
    """Short caption; URL stays clickable in WhatsApp."""
    return (
        f"Amma Home Foods — Order {str(order.get('order_number', '')).strip()} confirmed.\n"
        f"Track your order: {whatsapp_track_url(order)}"
    )


def send_order_confirmation_whatsapp(order) -> bool:
    """
    Send one confirmation image and the same two PDFs.
    Record each successful send so normal retries skip completed messages.
    """
    if order.get("whatsapp_confirmation_sent") is True:
        return True

    phone = str(order.get("phone", "")).strip()
    if not phone:
        return False

    order_number = str(order.get("order_number", "ORDER")).strip()
    order_id = order.get("_id")

    if order.get("whatsapp_confirmation_image_sent") is not True:
        image_data = whatsapp_confirmation_image(order)
        if not _evolution_go_request(
            "/send/media",
            phone,
            {
                "type": "image",
                "url": base64.b64encode(image_data).decode("ascii"),
                "filename": f"{order_number}.jpg",
                "caption": whatsapp_order_confirmation_caption(order),
            },
        ):
            return False

        db.orders.update_one(
            {"_id": order_id},
            {"$set": {
                "whatsapp_confirmation_image_sent": True,
                "whatsapp_confirmation_image_sent_at": now(),
            }},
        )
        order["whatsapp_confirmation_image_sent"] = True

    if order.get("whatsapp_order_pdf_sent") is not True:
        if not send_evolution_document(
            phone,
            order_id_pdf(order),
            f"{order_number}.pdf",
            "📄 Order Confirmation",
        ):
            return False

        db.orders.update_one(
            {"_id": order_id},
            {"$set": {
                "whatsapp_order_pdf_sent": True,
                "whatsapp_order_pdf_sent_at": now(),
            }},
        )
        order["whatsapp_order_pdf_sent"] = True

    if order.get("whatsapp_invoice_pdf_sent") is not True:
        if not send_evolution_document(
            phone,
            invoice_pdf(order),
            f"{order_number}-Invoice.pdf",
            "🧾 Order Invoice",
        ):
            return False

        db.orders.update_one(
            {"_id": order_id},
            {"$set": {
                "whatsapp_invoice_pdf_sent": True,
                "whatsapp_invoice_pdf_sent_at": now(),
            }},
        )
        order["whatsapp_invoice_pdf_sent"] = True

    db.orders.update_one(
        {"_id": order_id},
        {"$set": {
            "whatsapp_confirmation_sent": True,
            "whatsapp_confirmation_sent_at": now(),
        }},
    )
    order["whatsapp_confirmation_sent"] = True
    try:
        db.whatsapp_messages.update_one(
            {"order_id": order_id, "source": "order_confirmation"},
            {"$set": {
                "order_id": order_id, "phone": phone, "direction": "outbound",
                "message": whatsapp_order_confirmation_caption(order),
                "sent": True, "source": "order_confirmation", "created_at": now(),
            }},
            upsert=True,
        )
    except Exception as log_error:
        print("WHATSAPP ORDER LOG ERROR:", type(log_error).__name__)
    return True



def whatsapp_status_text(order, status: str) -> str:
    """Legacy text formatter kept for compatibility; status notifications use images."""
    order_number = str(order.get("order_number", "")).strip()
    track_url = whatsapp_track_url(order)
    clean_status = str(status or "").strip().lower()
    return (
        "AMMA HOME FOODS\n\n"
        f"Order update: {clean_status.replace('_', ' ').title()}\n"
        f"Order ID: {order_number}\n"
        f"Track: {track_url}"
    )


def whatsapp_status_content(order, status: str) -> dict:
    """Customer-facing status title/message."""
    clean_status = str(status or "").strip().lower()
    content = {
        "pending": ("ORDER RECEIVED", "Your order has been received successfully and is waiting to be processed.", "green"),
        "payment_pending": ("PAYMENT PENDING", "Your order is waiting for successful online payment.", "gold"),
        "payment_success": ("PAYMENT SUCCESSFUL", "Your online payment was received successfully and your order is confirmed.", "green"),
        "confirmed": ("ORDER CONFIRMED", "Your order is confirmed and has been accepted by Amma Home Foods.", "green"),
        "processing": ("ORDER BEING PREPARED", "Your order is now being freshly prepared and carefully packed.", "green"),
        "packed": ("ORDER PACKED", "Your order has been carefully packed and is ready for shipment.", "green"),
        "ready_to_ship": ("READY FOR SHIPMENT", "Your order is packed and ready to be handed over to the delivery partner.", "green"),
        "shipped": ("ORDER SHIPPED", "Your order has been handed over to the delivery partner and is on its way.", "blue"),
        "in_transit": ("ORDER IN TRANSIT", "Your package is moving through the delivery network.", "blue"),
        "out_for_delivery": ("OUT FOR DELIVERY", "Your Amma Home Foods order is out for delivery today.", "gold"),
        "delivered": ("ORDER DELIVERED", "Your order has been successfully delivered. We hope you enjoy the authentic homemade taste!", "green"),
        "cancelled": ("ORDER CANCELLED", "Your order has been cancelled. Please contact Amma Home Foods if you need assistance.", "red"),
        "payment_failed": ("PAYMENT FAILED", "We could not complete the online payment for this order. Please try again or contact us.", "red"),
        "returned": ("ORDER RETURNED", "Your shipment has been marked as returned. Please contact Amma Home Foods if you need assistance.", "red"),
        "payment_collected": ("PAYMENT COLLECTED", "Your Cash on Delivery payment has been collected successfully.", "green"),
        "awb_assigned": ("SHIPMENT ASSIGNED", "A shipment has been assigned to your order.", "blue"),
    }
    title, message, tone = content.get(
        clean_status,
        ("ORDER UPDATE", f"Your order status is now {clean_status.replace('_', ' ').title()}.", "green"),
    )
    return {"status": clean_status, "title": title, "message": message, "tone": tone}


def whatsapp_status_image(order, status: str) -> bytes:
    """Keep status notifications in the same 3rd-reference visual language."""
    W, H = 1080, 1320
    green = (8, 91, 57)
    dark = (22, 57, 43)
    cream = (255, 253, 239)
    outer = (35, 171, 103)
    light = (232, 244, 222)
    white = (255, 255, 255)
    blue = (225, 242, 251)
    gold = (250, 241, 207)
    red = (250, 228, 225)
    border = (208, 226, 207)

    tone = whatsapp_status_content(order, status)
    tone_fill = {"green": light, "blue": blue, "gold": gold, "red": red}.get(tone["tone"], light)

    im = Image.new("RGB", (W, H), outer)
    draw = ImageDraw.Draw(im)
    _rounded(draw, (66, 20, W-66, H-20), 34, cream)

    logo = _fetch_brand_logo_image()
    draw.ellipse((94, 60, 235, 201), fill=white)
    if logo:
        logo.thumbnail((120, 120), Image.Resampling.LANCZOS)
        _paste_contain(im, logo, (105, 70, 224, 190))
    else:
        draw.text((164, 130), "AHF", fill=green, font=_whatsapp_font(35, True), anchor="mm")

    draw.text((258, 72), "Amma Home Foods", fill=dark, font=_whatsapp_font(35, True))
    draw.text((258, 116), "Authentic Taste • Pure Love", fill=green, font=_whatsapp_font(18, False))
    draw.text((258, 148), BRAND_ADDRESS, fill=dark, font=_whatsapp_font(15, False))
    draw.text((258, 174), BRAND_PHONES, fill=dark, font=_whatsapp_font(15, False))

    _rounded(draw, (92, 230, W-92, 350), 22, green)
    draw.text((W//2, 270), tone["title"], fill=white,
              font=_whatsapp_font(31, True), anchor="mm")
    draw.text((W//2, 318), "AMMA HOME FOODS • ORDER UPDATE",
              fill=(218, 239, 224), font=_whatsapp_font(15, False), anchor="mm")

    customer_name = str(
        order.get("customer_name")
        or (order.get("shipping") or {}).get("name")
        or "Customer"
    ).strip()
    order_number = str(order.get("order_number", "")).strip()
    total = float(order.get("total", 0) or 0)
    draw.text((105, 385), f"Hello {customer_name}!", fill=dark, font=_whatsapp_font(21, True))
    lines = _fit_text(draw, tone["message"], _whatsapp_font(19, False), W-210)
    yy = 420
    for line in lines[:3]:
        draw.text((105, yy), line, fill=dark, font=_whatsapp_font(19, False))
        yy += 27

    card_y1 = max(505, yy+15)
    _rounded(draw, (92, card_y1, W-92, card_y1+200), 20, tone_fill, border, 2)
    draw.text((116, card_y1+20), "ORDER DETAILS", fill=green, font=_whatsapp_font(24, True))

    rows = [
        ("Order ID", order_number),
        ("Payment", _order_payment_label(order)),
        ("Order Total", f"₹{total:,.2f}"),
        ("Status", tone["title"].title()),
    ]
    ry = card_y1+62
    for label, value in rows:
        draw.text((120, ry), label, fill=dark, font=_whatsapp_font(17, True))
        draw.text((285, ry), ":", fill=dark, font=_whatsapp_font(17, True))
        draw.text((315, ry), str(value), fill=dark, font=_whatsapp_font(17, False))
        ry += 33

    track_y = card_y1+225
    _rounded(draw, (92, track_y, W-92, track_y+142), 20, blue, (193, 219, 235), 2)
    draw.text((116, track_y+18), "🔗  TRACK YOUR ORDER", fill=green, font=_whatsapp_font(24, True))
    draw.text((120, track_y+54), "Track your order anytime:", fill=dark, font=_whatsapp_font(17, False))
    draw.text((125, track_y+93), whatsapp_track_url(order)[:95], fill=(20,105,190),
              font=_whatsapp_font(14, False))

    footer_y = track_y+165
    _rounded(draw, (92, footer_y, W-92, H-35), 22, green)
    draw.text((W//2, footer_y+42), "We'll keep you updated on WhatsApp",
              fill=white, font=_whatsapp_font(19, True), anchor="mm")
    draw.text((W//2, footer_y+74), "AMMA HOME FOODS",
              fill=white, font=_whatsapp_font(20, True), anchor="mm")
    draw.text((W//2, footer_y+108), "Authentic Taste • Pure Love",
              fill=(220, 238, 225), font=_whatsapp_font(15, False), anchor="mm")

    out = io.BytesIO()
    im.save(out, format="JPEG", quality=94, optimize=True, progressive=True)
    return out.getvalue()


def whatsapp_status_caption(order, status: str) -> str:
    tone = whatsapp_status_content(order, status)
    return (
        f"Amma Home Foods — {tone['title']}\n"
        f"Order: {str(order.get('order_number', '')).strip()}\n"
        f"Track: {whatsapp_track_url(order)}"
    )


_firebase_admin_lock = threading.Lock()
_firebase_admin_app = None


def _firebase_messaging():
    """Return Firebase Messaging after validating the Android app's Firebase project."""
    global _firebase_admin_app
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    expected_project_id = os.getenv("FIREBASE_PROJECT_ID", "amma-home-foods-firebase").strip()
    if not raw:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is not configured")
    try:
        service_account_info = json.loads(raw)
    except Exception as exc:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON") from exc
    service_account_project_id = str(service_account_info.get("project_id") or "").strip()
    if not service_account_project_id:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id")
    if expected_project_id and service_account_project_id != expected_project_id:
        raise RuntimeError(
            f"FIREBASE_PROJECT_ID_MISMATCH: Android app expects {expected_project_id}, "
            f"but the service account belongs to {service_account_project_id}"
        )
    with _firebase_admin_lock:
        import firebase_admin
        from firebase_admin import credentials, messaging
        if _firebase_admin_app is None:
            try:
                _firebase_admin_app = firebase_admin.get_app()
            except ValueError:
                options = {"projectId": expected_project_id} if expected_project_id else None
                _firebase_admin_app = firebase_admin.initialize_app(
                    credentials.Certificate(service_account_info),
                    options=options,
                )
        initialized_project_id = str(getattr(_firebase_admin_app, "project_id", "") or "").strip()
        if expected_project_id and initialized_project_id and initialized_project_id != expected_project_id:
            raise RuntimeError(
                f"FIREBASE_INITIALIZED_PROJECT_MISMATCH: expected {expected_project_id}, "
                f"but Firebase Admin is initialized for {initialized_project_id}"
            )
    return messaging


def record_customer_order_notification(order: dict, status: str, event_key: str = "") -> None:
    """Persist an idempotent, account-scoped in-app order notification."""
    user_id = order.get("user_id")
    if not user_id:
        return
    clean_status = str(status or "").strip().lower()
    if not clean_status:
        return
    content = whatsapp_status_content(order, clean_status)
    title = content.get("title", "ORDER UPDATE")
    message = content.get("message", "Your order has a new update.")
    if clean_status == "payment_success":
        title = "PAYMENT SUCCESSFUL"
        message = "Your online payment was received successfully. Your order is confirmed."
    elif clean_status == "payment_pending":
        title = "PAYMENT PENDING"
        message = "Your order is saved and is waiting for successful online payment."
    elif clean_status == "payment_cod_pending":
        title = "COD PAYMENT PENDING"
        message = "Cash on Delivery is selected. Pay the delivery amount when your order arrives."
    order_id = str(order.get("_id") or order.get("id") or "")
    order_number = str(order.get("order_number") or order.get("order_id") or "")
    dedupe_key = str(event_key or clean_status)
    if not order_id:
        return
    notification_id = f"{order_id}:{dedupe_key}"
    notification = {
        "_id": notification_id,
        "user_id": user_id,
        "order_id": order_id,
        "order_number": order_number,
        "status": clean_status,
        "title": title.title(),
        "message": message,
        "created_at": now(),
        "read_at": None,
    }
    try:
        db.customer_notifications.update_one(
            {"_id": notification_id},
            {"$setOnInsert": notification},
            upsert=True,
        )
    except Exception as exc:
        # Notification persistence must not interrupt checkout or order updates.
        print("CUSTOMER IN-APP NOTIFICATION ERROR:", type(exc).__name__)


def send_order_status_android_push(order: dict, status: str) -> tuple[int, int]:
    """Persist the customer feed event, then send push only to opted-in devices."""
    record_customer_order_notification(order, status)
    user_id = order.get("user_id")
    if not user_id:
        return (0, 0)
    devices = list(db.android_push_tokens.find({
        "user_id": user_id,
        "order_updates_opt_in": True,
    }))
    if not devices:
        return (0, 0)
    try:
        messaging = _firebase_messaging()
    except Exception as exc:
        print("ANDROID ORDER PUSH CONFIG ERROR:", type(exc).__name__)
        return (0, len(devices))
    content = whatsapp_status_content(order, status)
    sent = 0
    failed = 0
    track_url = whatsapp_track_url(order)
    for device in devices:
        token = str(device.get("token") or "")
        if not token:
            failed += 1
            continue
        already_sent = db.android_push_deliveries.find_one({
            "order_id": order.get("_id"),
            "status": str(status),
            "device_id": device["_id"],
            "kind": "order_status",
            "delivery_status": "sent",
        })
        if already_sent:
            continue
        try:
            messaging.send(messaging.Message(
                notification=messaging.Notification(
                    title=f"Amma Home Foods — {content['title']}",
                    body=content["message"],
                ),
                data={
                    "type": "order_status",
                    "status": str(status),
                    "order_id": str(order.get("_id", "")),
                    "order_number": str(order.get("order_number", "")),
                    "url": track_url,
                },
                token=token,
                android=messaging.AndroidConfig(priority="high", notification=messaging.AndroidNotification(channel_id="order_updates")),
            ))
            sent += 1
            db.android_push_deliveries.insert_one({
                "user_id": user_id, "order_id": order.get("_id"),
                "device_id": device["_id"], "status": str(status), "kind": "order_status",
                "delivery_status": "sent", "created_at": now(),
            })
        except Exception as exc:
            failed += 1
            error_code = getattr(exc, "code", "")
            if str(error_code).upper().endswith("UNREGISTERED"):
                db.android_push_tokens.delete_one({"_id": device["_id"]})
            db.android_push_deliveries.insert_one({
                "user_id": user_id, "order_id": order.get("_id"),
                "device_id": device["_id"], "status": str(status), "kind": "order_status",
                "delivery_status": "failed", "error_type": type(exc).__name__,
                "created_at": now(),
            })
    return (sent, failed)


def send_order_status_whatsapp(order, status: str) -> bool:
    """Send order status through opted-in Android devices and existing WhatsApp channel."""
    clean_status = str(status or "").strip().lower()
    if not clean_status:
        return False
    try:
        send_order_status_android_push(order, clean_status)
    except Exception as exc:
        print("ANDROID ORDER PUSH ERROR:", type(exc).__name__)
    if order.get("whatsapp_last_status_sent") == clean_status:
        return True

    phone = str(order.get("phone", "")).strip()
    if not phone:
        return False

    image_data = whatsapp_status_image(order, clean_status)
    sent = _evolution_go_request(
        "/send/media",
        phone,
        {
            "type": "image",
            "url": base64.b64encode(image_data).decode("ascii"),
            "filename": f"{str(order.get('order_number', 'ORDER')).strip()}-{clean_status}.jpg",
            "caption": whatsapp_status_caption(order, clean_status),
        },
    )

    if sent:
        db.orders.update_one(
            {"_id": order["_id"]},
            {
                "$set": {
                    "whatsapp_last_status_sent": clean_status,
                    "whatsapp_last_status_sent_at": now(),
                }
            },
        )
        try:
            db.whatsapp_messages.update_one(
                {"order_id": order["_id"], "source": "order_status", "status": clean_status},
                {"$set": {
                    "order_id": order["_id"], "phone": phone, "direction": "outbound",
                    "message": whatsapp_status_caption(order, clean_status),
                    "sent": True, "source": "order_status", "status": clean_status,
                    "created_at": now(),
                }},
                upsert=True,
            )
        except Exception as log_error:
            print("WHATSAPP STATUS LOG ERROR:", type(log_error).__name__)
    return sent

def get_resend_sender(purpose: str = "accounts") -> str:
    purpose_key = f"RESEND_FROM_EMAIL_{purpose.upper()}"
    return (
        os.getenv(purpose_key)
        or os.getenv("RESEND_FROM_EMAIL")
        or "Amma Home Foods <noreply@ammahomepickles.in>"
    ).strip()


def send_resend_email(
    to_email: str,
    subject: str,
    html: str,
    purpose: str = "accounts",
):
    key = os.getenv("RESEND_API_KEY", "")

    if not key:
        raise HTTPException(
            status_code=503,
            detail="Email service is not configured",
        )

    resend_from = get_resend_sender(purpose)

    try:
        response = requests.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            json={
                "from": resend_from,
                "to": [to_email],
                "subject": subject,
                "html": html,
            },
            timeout=20,
        )

        response.raise_for_status()
        return True

    except Exception as e:
        print(
            "RESEND EMAIL ERROR:",
            {"purpose": purpose, "error_type": type(e).__name__},
        )

        if "response" in locals():
            print(
                "RESEND HTTP STATUS:",
                getattr(response, "status_code", "unavailable"),
            )

        return False

def run_due_marketing_email_campaigns():
    if db is None:
        return

    current = now()
    schedules = list(db.campaign_email_schedules.find({
    "enabled": True,
    "status": "scheduled",
    "scheduled_at": {"$lte": current.replace(tzinfo=None)},
}))

    for schedule in schedules:
        campaign_id = schedule["campaign_id"]
        campaign = db.campaigns.find_one({
            "_id": campaign_id,
            "approval_status": "approved",
        })
        if not campaign:
            db.campaign_email_schedules.update_one(
                {"_id": schedule["_id"], "status": "scheduled"},
                {"$set": {
                    "status": "blocked",
                    "last_error": "Campaign is missing or not approved",
                    "updated_at": now(),
                }},
            )
            continue

        dry_run = os.getenv("MARKETING_EMAIL_DRY_RUN", "true").strip().lower() == "true"
        if not dry_run:
            # Terminalize exhausted records even when the recipient has since opted out
            # or no longer has a valid email; otherwise the schedule could stay pending forever.
            terminal_at = now()
            stale_before = current - timedelta(hours=2)
            db.campaign_email_deliveries.update_many(
                {"campaign_id": campaign_id, "status": "failed", "attempts": {"$gte": 3}},
                {"$set": {"status": "failed_permanent", "last_error": "Maximum email attempts reached; admin review required", "updated_at": terminal_at}},
            )
            db.campaign_email_deliveries.update_many(
                {"campaign_id": campaign_id, "status": "sending", "attempts": {"$gte": 3}, "updated_at": {"$lte": stale_before}},
                {"$set": {"status": "failed_permanent", "last_error": "Maximum email attempts reached; stale send requires admin review", "updated_at": terminal_at}},
            )

        subject = f"{campaign.get('event') or campaign.get('name') or 'Festival Specials'} — Amma Home Foods"
        event_name = html.escape(str(campaign.get("event") or campaign.get("name") or "Festival Specials"))
        title = html.escape(str(campaign.get("hero_title") or f"{event_name} Specials"))
        subtitle = html.escape(str(campaign.get("hero_subtitle") or "Authentic homemade flavours from Amma Home Foods."))
        offer_text = html.escape(str(campaign.get("offer_text") or "Explore our homemade pickles and Pindi Vantalu."))
        cta_text = html.escape(str(campaign.get("cta_text") or "Shop Festival Specials"))
        cta_link_raw = str(campaign.get("cta_link") or "https://www.ammahomepickles.in/")
        validated_cta_link = validate_marketing_cta_url(cta_link_raw)
        if not validated_cta_link:
            print("MARKETING EMAIL BLOCKED: invalid CTA URL", {"campaign_id": str(campaign_id)})
            # Do not send a campaign with an untrusted CTA destination.
            if os.getenv("MARKETING_EMAIL_DRY_RUN", "true").strip().lower() != "true":
                db.campaign_email_schedules.update_one(
                    {"_id": schedule["_id"], "status": "scheduled"},
                    {"$set": {"status": "blocked", "last_error": "Invalid CTA URL; use the official website only", "updated_at": now()}},
                )
            continue
        cta_link = html.escape(validated_cta_link, quote=True)
        hero_image = str(campaign.get("hero_image") or "").strip()
        poster_html = (
            f'<img src="{html.escape(hero_image, quote=True)}" alt="{title}" '
            'style="display:block;width:100%;max-width:620px;height:auto;border:0;border-radius:14px;margin:0 auto 24px;" />'
            if hero_image.startswith("https://") else ""
        )

        recipients = db.users.find(
            {
                "role": "customer",
                "marketing_opt_in": True,
                "email": {"$type": "string", "$regex": r"\S"},
            },
            {"email": 1, "name": 1},
        )
        sent = 0
        failed = 0
        skipped = 0

        if dry_run:
            eligible_count = sum(
                1 for recipient in recipients
                if str(recipient.get("email") or "").strip()
            )
            print(
                "MARKETING EMAIL DRY RUN:",
                {
                    "campaign_id": str(campaign_id),
                    "eligible_recipients": eligible_count,
                    "emails_sent": 0,
                },
            )
            continue

        for recipient in recipients:

            email_address = str(recipient.get("email") or "").strip().lower()
            if not email_address:
                skipped += 1
                continue

            delivery_key = {
                "campaign_id": campaign_id,
                "recipient_email": email_address,
            }

            max_attempts = 3
            existing = db.campaign_email_deliveries.find_one(delivery_key)
            if existing and existing.get("status") in {"sent", "skipped_opt_out", "failed_permanent"}:
                skipped += 1
                continue

            # Convert exhausted legacy/retry records to a terminal review state.
            if existing and int(existing.get("attempts", 0) or 0) >= max_attempts and existing.get("status") in {"failed", "sending"}:
                lease_time = existing.get("updated_at")
                if lease_time and lease_time.tzinfo is None:
                    lease_time = lease_time.replace(tzinfo=timezone.utc)
                is_stale_sending = existing.get("status") == "sending" and (not lease_time or lease_time <= current - timedelta(hours=2))
                if existing.get("status") == "failed" or is_stale_sending:
                    db.campaign_email_deliveries.update_one(
                        {**delivery_key, "status": existing.get("status"), "attempts": existing.get("attempts")},
                        {"$set": {"status": "failed_permanent", "last_error": "Maximum email attempts reached; admin review required", "updated_at": now()}},
                    )
                    skipped += 1
                    continue

            if existing and existing.get("status") == "sending":
                lease_time = existing.get("updated_at")
                if lease_time and lease_time.tzinfo is None:
                    lease_time = lease_time.replace(tzinfo=timezone.utc)
                if lease_time and lease_time > current - timedelta(hours=2):
                    skipped += 1
                    continue

            attempt_number = 1
            try:
                db.campaign_email_deliveries.insert_one({
                    **delivery_key,
                    "status": "sending",
                    "attempts": attempt_number,
                    "created_at": now(),
                    "updated_at": now(),
                })
            except DuplicateKeyError:
                # Retry only failed or expired claims below the attempt limit.
                stale_before = current - timedelta(hours=2)
                claimed = db.campaign_email_deliveries.find_one_and_update(
                    {
                        **delivery_key,
                        "$or": [
                            {"status": "failed", "attempts": {"$lt": max_attempts}},
                            {"status": "failed", "attempts": {"$exists": False}},
                            {"status": "sending", "updated_at": {"$lte": stale_before}, "attempts": {"$lt": max_attempts}},
                            {"status": "sending", "updated_at": {"$lte": stale_before}, "attempts": {"$exists": False}},
                        ],
                    },
                    {
                        "$set": {"status": "sending", "updated_at": now(), "last_error": None},
                        "$inc": {"attempts": 1},
                    },
                    return_document=ReturnDocument.AFTER,
                )
                if not claimed:
                    skipped += 1
                    continue
                attempt_number = int(claimed.get("attempts", 1) or 1)
            except PyMongoError as exc:
                print("MARKETING EMAIL DELIVERY CLAIM FAILED:", {"campaign_id": str(campaign_id), "error_type": type(exc).__name__})
                failed += 1
                continue


            try:
                # Re-check consent immediately before the send.
                still_opted_in = db.users.find_one({
                    "_id": recipient["_id"],
                    "role": "customer",
                    "marketing_opt_in": True,
                    "email": {"$type": "string", "$regex": r"\S"},
                })
                if not still_opted_in:
                    db.campaign_email_deliveries.update_one(
                        delivery_key,
                        {"$set": {"status": "skipped_opt_out", "updated_at": now()}},
                    )
                    skipped += 1
                    continue

                customer_name = html.escape(str(still_opted_in.get("name") or "there"))
                unsubscribe_token = marketing_unsubscribe_token_for(still_opted_in)
                unsubscribe_base = os.getenv("MARKETING_UNSUBSCRIBE_BASE_URL", "https://api.ammahomepickles.in").strip().rstrip("/")
                unsubscribe_parts = urlsplit(unsubscribe_base)
                if (unsubscribe_parts.scheme.lower() != "https"
                        or unsubscribe_parts.hostname != "api.ammahomepickles.in"
                        or unsubscribe_parts.username or unsubscribe_parts.password
                        or unsubscribe_parts.port not in (None, 443)
                        or unsubscribe_parts.path or unsubscribe_parts.query or unsubscribe_parts.fragment):
                    raise ValueError("MARKETING_UNSUBSCRIBE_BASE_URL must be https://api.ammahomepickles.in")
                unsubscribe_url = html.escape(f"{unsubscribe_base}/api/auth/marketing-unsubscribe?token={unsubscribe_token}", quote=True)
                email_html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f1e7;font-family:Arial,Helvetica,sans-serif;color:#24372b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f1e7;padding:24px 10px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fffdf6;border-radius:18px;overflow:hidden;">
<tr><td style="padding:26px 26px 10px;text-align:center;border-bottom:1px solid #eee5d4;">
<div style="font-size:25px;font-weight:700;color:#24553b;">Amma Home Foods</div>
<div style="font-size:11px;letter-spacing:2px;color:#9b7431;margin-top:7px;">AUTHENTIC TASTE · PURE LOVE</div></td></tr>
<tr><td style="padding:24px;">{poster_html}
<p>Dear {customer_name},</p><h1 style="font-family:Georgia,serif;color:#9d2528;">{title}</h1>
<p style="line-height:1.65;">{subtitle}</p>
<div style="background:#f7f0df;border-left:4px solid #c79b42;padding:16px;border-radius:8px;"><strong>{offer_text}</strong></div>
<p style="text-align:center;margin:26px 0;"><a href="{cta_link}" style="display:inline-block;background:#245b3d;color:#fff;text-decoration:none;font-weight:bold;padding:15px 26px;border-radius:9px;">{cta_text} →</a></p>
<p>Thank you for being part of the Amma Home Foods family.</p><p>With love,<br><strong>Team Amma Home Foods</strong></p></td></tr>
<tr><td style="background:#f0eadc;padding:16px 22px;text-align:center;font-size:11px;line-height:1.6;color:#6d766e;">You are receiving this email because you opted in to marketing updates from Amma Home Foods. <a href="{unsubscribe_url}" style="color:#245b3d;text-decoration:underline;">Unsubscribe from promotional emails</a>.</td></tr>
</table></td></tr></table></body></html>'''

                ok = bool(
                    send_resend_email(
                        email_address,
                        subject,
                        email_html,
                        purpose="offers",
                    )
                )
                db.campaign_email_deliveries.update_one(
                    delivery_key,
                    {"$set": {
                        "status": "sent" if ok else ("failed_permanent" if attempt_number >= max_attempts else "failed"),
                        "sent_at": now() if ok else None,
                        "updated_at": now(),
                        "last_error": None if ok else ("Maximum email attempts reached; admin review required" if attempt_number >= max_attempts else "Email provider did not confirm success"),
                    }},
                )
                if ok:
                    sent += 1
                else:
                    failed += 1
            except Exception as exc:
                db.campaign_email_deliveries.update_one(
                    delivery_key,
                    {"$set": {
                        "status": "failed_permanent" if attempt_number >= max_attempts else "failed",
                        "last_error": ("Maximum email attempts reached; admin review required" if attempt_number >= max_attempts else str(exc)[:500]),
                        "updated_at": now(),
                    }},
                )
                failed += 1

        db.marketing_broadcasts.insert_one({
            "campaign_id": campaign_id,
            "channel": "email",
            "source": "hourly_scheduler",
            "status": "completed" if failed == 0 else "partial",
            "sent": sent,
            "failed": failed,
            "skipped_duplicates_or_opt_out": skipped,
            "created_at": now(),
        })

        # Failed sends remain retryable on the next hourly check.
        remaining = db.campaign_email_deliveries.count_documents({
            "campaign_id": campaign_id,
            "status": {"$in": ["failed", "sending"]},
        })
        if remaining == 0:
            permanent_failures = db.campaign_email_deliveries.count_documents({
                "campaign_id": campaign_id,
                "status": "failed_permanent",
            })
            final_status = "completed_with_failures" if permanent_failures else "completed"
            db.campaign_email_schedules.update_one(
                {"_id": schedule["_id"], "status": "scheduled"},
                {"$set": {"status": final_status, "completed_at": now(), "updated_at": now(), "permanent_failures": permanent_failures}},
            )


def _render_custom_marketing_text(template: str, customer: dict, campaign: Optional[dict] = None) -> str:
    """Resolve only documented, non-sensitive customer/campaign placeholders."""
    campaign = campaign or {}
    values = {
        "customer_name": str(customer.get("name") or "there").strip(),
        "campaign_name": str(campaign.get("name") or "Amma Home Foods").strip(),
        "website_url": "https://www.ammahomepickles.in",
        "order_count": str(customer.get("order_count") or 0),
    }
    rendered = str(template)
    for key, value in values.items():
        rendered = rendered.replace("{{" + key + "}}", value)
    return rendered


def run_due_custom_marketing_messages():
    """Process a bounded recipient batch; ambiguous stale jobs go to manual review."""
    if db is None:
        return
    current = now()
    stale_before = current - timedelta(hours=2)
    db.marketing_message_jobs.update_many(
        {"status": "sending", "started_at": {"$lte": stale_before}},
        {"$set": {"status": "needs_review", "last_error": "Worker stopped during delivery; provider acceptance is ambiguous. Verify provider logs before retrying.", "updated_at": current}},
    )
    jobs = list(db.marketing_message_jobs.find({
        "status": "queued", "scheduled_at": {"$lte": current}
    }).sort("scheduled_at", ASCENDING).limit(3))
    for job in jobs:
        claimed = now()
        claim = db.marketing_message_jobs.update_one(
            {"_id": job["_id"], "status": "queued"},
            {"$set": {"status": "sending", "started_at": claimed, "updated_at": claimed}},
        )
        if not claim.modified_count:
            continue
        sent = int(job.get("sent", 0) or 0)
        failed = int(job.get("failed", 0) or 0)
        skipped = int(job.get("skipped", 0) or 0)
        try:
            campaign = None
            if job.get("campaign_id"):
                campaign = db.campaigns.find_one({"_id": job["campaign_id"], "approval_status": "approved"})
            if job.get("campaign_id") and not campaign:
                db.marketing_message_jobs.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {"status": "blocked", "last_error": "Linked campaign is missing or is no longer approved.", "updated_at": now()}})
                continue
            if campaign:
                campaign_start = parse_offer_datetime(campaign.get("start_at"))
                campaign_end = parse_offer_datetime(campaign.get("end_at"))
                dispatch_time = now()
                if (campaign_start and dispatch_time < campaign_start) or (campaign_end and dispatch_time > campaign_end):
                    db.marketing_message_jobs.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {"status": "blocked", "last_error": "Linked campaign is outside its active dates at dispatch time.", "updated_at": now()}})
                    continue
            recipient_ids = job.get("customer_ids", [])
            cursor = int(job.get("cursor", 0) or 0)
            batch_ids = recipient_ids[cursor:cursor + 25]
            overrides = job.get("message_overrides") if isinstance(job.get("message_overrides"), dict) else {}
            message_image = job.get("image_url")
            if message_image is None and campaign:
                message_image = campaign.get("hero_image") or ""
            if message_image:
                image_parts = urlsplit(str(message_image).strip())
                if image_parts.scheme != "https" or image_parts.hostname not in {"res.cloudinary.com", "cloudinary.com"} or image_parts.username or image_parts.password or image_parts.port:
                    message_image = ""
            cta_text = str(job.get("cta_text") or (campaign or {}).get("cta_text") or "Shop Amma Home Foods").strip()
            cta_link = str(job.get("cta_link") or (campaign or {}).get("cta_link") or "https://www.ammahomepickles.in").strip()
            if cta_link.startswith("/"):
                cta_link = "https://www.ammahomepickles.in" + cta_link
            cta_parts = urlsplit(cta_link)
            if cta_parts.scheme != "https" or cta_parts.hostname not in {"ammahomepickles.in", "www.ammahomepickles.in", "wa.me", "www.whatsapp.com"} or cta_parts.username or cta_parts.password or cta_parts.port:
                cta_text = "Shop Amma Home Foods"
                cta_link = "https://www.ammahomepickles.in"
            for user_id in batch_ids:
                try:
                    customer = db.users.find_one({"_id": user_id, "role": "customer"})
                except Exception:
                    customer = None
                if not customer or not customer.get("marketing_opt_in"):
                    skipped += 1
                    continue
                base_message = overrides.get(str(customer["_id"]), job.get("message", ""))
                rendered = _render_custom_marketing_text(base_message, customer, campaign)
                for channel in (["email", "whatsapp"] if job.get("channel") == "both" else [job.get("channel")]):
                    contact = str(customer.get("email") or "").strip() if channel == "email" else str(customer.get("phone") or "").strip()
                    if channel != "android_push" and not contact:
                        skipped += 1
                        continue
                    if channel == "android_push":
                        # Keep a delivery record even when no eligible device exists.
                        # This makes skipped push recipients diagnosable in the admin UI
                        # without exposing the underlying FCM registration token.
                        registered_devices = list(db.android_push_tokens.find({"user_id": customer["_id"]}, {"token": 1, "consent": 1, "marketing_opt_in": 1}))
                        push_devices = [
                            device for device in registered_devices
                            if device.get("consent") is True and device.get("marketing_opt_in") is True
                        ]
                        if not push_devices:
                            if not registered_devices:
                                skip_reason = "No Android device is registered to this customer account. Open the installed app, sign in to this same customer account, and enable Android notifications."
                                skip_code = "android_device_not_registered"
                            elif not any(device.get("consent") is True for device in registered_devices):
                                skip_reason = "Android promotional push consent is not enabled for this device."
                                skip_code = "android_push_consent_missing"
                            else:
                                skip_reason = "Android promotional marketing consent is not enabled for this device."
                                skip_code = "android_marketing_consent_missing"
                            db.marketing_delivery_logs.insert_one({
                                "job_id": job["_id"], "customer_id": customer["_id"], "channel": channel,
                                "status": "skipped", "reason_code": skip_code, "error": skip_reason,
                                "registered_device_count": len(registered_devices),
                                "eligible_device_count": 0, "created_at": now(), "updated_at": now(),
                            })
                            skipped += 1
                            continue
                    log = {
                        "job_id": job["_id"], "customer_id": customer["_id"], "channel": channel,
                        "status": "sending", "created_at": now(), "updated_at": now(),
                    }
                    log_result = db.marketing_delivery_logs.insert_one(log)
                    try:
                        rendered_subject = _render_custom_marketing_text(job.get("subject", "Amma Home Foods"), customer, campaign)
                        if channel == "android_push":
                            # Persist a customer-visible inbox item independently of FCM delivery.
                            # The stable ID prevents duplicates if the worker safely retries.
                            inbox_id = f"marketing:{job['_id']}:{customer['_id']}"
                            db.customer_notifications.update_one(
                                {"_id": inbox_id},
                                {"$setOnInsert": {
                                    "_id": inbox_id,
                                    "user_id": customer["_id"],
                                    "status": "marketing_campaign",
                                    "type": "custom_marketing",
                                    "title": rendered_subject[:180] or "Amma Home Foods update",
                                    "message": rendered[:1000],
                                    "campaign_id": str(campaign["_id"]) if campaign else "",
                                    "image_url": str(message_image or ""),
                                    "cta_link": str(cta_link or ""),
                                    "cta_text": str(cta_text or "Shop Amma Home Foods"),
                                    "created_at": now(),
                                    "read_at": None,
                                }},
                                upsert=True,
                            )
                            messaging = _firebase_messaging()
                            delivered = 0
                            push_failures = []
                            push_failure_details = []
                            campaign_id_value = str(campaign["_id"]) if campaign else ""
                            target_path = f"/campaign/{campaign_id_value}" if campaign_id_value else "/home"
                            notification_args = {"title": rendered_subject[:180] or "Amma Home Foods", "body": rendered[:1000]}
                            if message_image:
                                notification_args["image"] = str(message_image)
                            for device in push_devices:
                                token = str(device.get("token") or "").strip()
                                if not token:
                                    push_failures.append("EMPTY_DEVICE_TOKEN")
                                    continue
                                try:
                                    messaging.send(messaging.Message(
                                        notification=messaging.Notification(**notification_args),
                                        data={
                                            "type": "custom_marketing",
                                            "campaign_id": campaign_id_value,
                                            "target_path": target_path,
                                            "url": cta_link,
                                            "image_url": str(message_image or ""),
                                            "cta_text": cta_text[:80],
                                        },
                                        token=token,
                                        android=messaging.AndroidConfig(
                                            priority="high",
                                            notification=messaging.AndroidNotification(
                                                channel_id="marketing_updates_v2",
                                                image=str(message_image) if message_image else None,
                                            ),
                                        ),
                                    ))
                                    delivered += 1
                                except Exception as push_exc:
                                    error_code = str(getattr(push_exc, "code", "") or type(push_exc).__name__)
                                    safe_error = str(push_exc).replace(token, "[redacted]")[:300]
                                    push_failures.append(error_code[:100])
                                    push_failure_details.append({"code": error_code[:100], "message": safe_error})
                                    if error_code.upper().endswith("UNREGISTERED"):
                                        db.android_push_tokens.delete_one({"_id": device["_id"]})
                                    print("CUSTOM ANDROID PUSH ERROR:", error_code[:100], safe_error)
                            ok = delivered > 0
                            db.marketing_delivery_logs.update_one(
                                {"_id": log_result.inserted_id},
                                {"$set": {
                                    "status": "sent" if ok else "failed",
                                    "updated_at": now(),
                                    "delivered_device_count": delivered,
                                    "eligible_device_count": len(push_devices),
                                    "failed_device_count": len(push_failures),
                                    "error_codes": push_failures[:10],
                                    "error_details": push_failure_details[:5],
                                    "error": None if ok else (
                                        "FCM rejected every eligible device: " + ", ".join(push_failures[:5])
                                        if push_failures else "No eligible device accepted the push."
                                    ),
                                }},
                            )
                            if not ok:
                                failed += 1
                                continue
                        elif channel == "email":
                            safe_body = html.escape(rendered).replace("\n", "<br>")
                            safe_title = html.escape(str((campaign or {}).get("hero_title") or rendered_subject))
                            safe_customer_name = html.escape(str(customer.get("name") or "Customer"))
                            greeting_markup = f"<p style='font-size:14px;color:#35453b;margin:0 0 14px'>Dear {safe_customer_name},</p>" if campaign else ""
                            safe_subtitle = html.escape(str((campaign or {}).get("hero_subtitle") or "Authentic homemade flavours, made for your celebrations."))
                            safe_cta_text = html.escape(cta_text)
                            safe_cta_link = html.escape(cta_link, quote=True)
                            hero_markup = f"<tr><td style='padding:20px 20px 0'><img src='{html.escape(str(message_image), quote=True)}' alt='Amma Home Foods festive collection' width='560' style='display:block;width:100%;max-width:560px;height:auto;border-radius:14px;border:0'/></td></tr>" if message_image else ""
                            unsubscribe_token = marketing_unsubscribe_token_for(customer)
                            unsubscribe_base = os.getenv("MARKETING_UNSUBSCRIBE_BASE_URL", "https://api.ammahomepickles.in").strip().rstrip("/")
                            unsubscribe_parts = urlsplit(unsubscribe_base)
                            if (unsubscribe_parts.scheme.lower() != "https" or unsubscribe_parts.hostname != "api.ammahomepickles.in" or unsubscribe_parts.username or unsubscribe_parts.password or unsubscribe_parts.port not in (None, 443) or unsubscribe_parts.path or unsubscribe_parts.query or unsubscribe_parts.fragment):
                                raise ValueError("MARKETING_UNSUBSCRIBE_BASE_URL must be https://api.ammahomepickles.in")
                            unsubscribe_url = html.escape(f"{unsubscribe_base}/api/auth/marketing-unsubscribe?token={unsubscribe_token}", quote=True)
                            email_html = f"""<!doctype html><html><body style="margin:0;padding:0;background:#f4f0e7;font-family:Arial,Helvetica,sans-serif;color:#26362d">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f0e7;padding:28px 10px"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fffdf7;border:1px solid #e9e0cf;border-radius:18px;overflow:hidden">
<tr><td align="center" style="padding:24px 20px 18px;border-bottom:1px solid #eee5d7"><div style="font-size:23px;font-weight:700;color:#225c3c;letter-spacing:.2px">Amma Home Foods</div><div style="margin-top:6px;font-size:10px;letter-spacing:2px;color:#a87a30">AUTHENTIC TASTE · PURE LOVE</div></td></tr>
{hero_markup}
<tr><td style="padding:24px 20px 28px"><div style="font-size:11px;letter-spacing:1.5px;color:#9a793e;text-transform:uppercase">{safe_subtitle}</div><h1 style="font-family:Georgia,serif;font-size:30px;line-height:1.2;color:#a52a2a;margin:10px 0 16px">{safe_title}</h1>{greeting_markup}<div style="font-size:15px;line-height:1.8;color:#35453b">{safe_body}</div>
<div style="text-align:center;padding:24px 0 10px"><a href="{safe_cta_link}" style="display:inline-block;background:#225c3c;color:#fffdf7;text-decoration:none;font-weight:700;font-size:14px;padding:15px 26px;border-radius:8px">{safe_cta_text} &nbsp;→</a></div>
<p style="font-size:13px;line-height:1.7;color:#526157;margin:20px 0 0">Thank you for being part of the Amma Home Foods family.<br/><strong>With love,<br/>Team Amma Home Foods</strong></p></td></tr>
<tr><td align="center" style="padding:18px 20px;background:#f0e9dc;font-size:11px;line-height:1.7;color:#7d786d">You are receiving this festival email because you opted in to marketing updates from Amma Home Foods.<br/><a href="{unsubscribe_url}" style="color:#5d6e5f;text-decoration:underline">Unsubscribe from email and WhatsApp marketing</a></td></tr>
</table></td></tr></table></body></html>"""
                            ok = send_resend_email(contact, rendered_subject, email_html, purpose="marketing")
                        else:
                            whatsapp_text = rendered_subject[:160] + "\n\n" + rendered[:3200].rstrip() + "\n\n" + cta_text[:80] + ": " + cta_link[:300] + "\n\nAmma Home Foods | Update your marketing preferences in your account to stop promotional messages."
                            if message_image:
                                # WhatsApp image captions have a tighter limit than plain text; preserve CTA.
                                whatsapp_caption = rendered_subject[:120] + "\n\n" + rendered[:500].rstrip() + "\n\n" + cta_text[:80] + ": " + cta_link[:220] + "\n\nAmma Home Foods"
                                ok = send_evolution_image_url(contact, str(message_image), whatsapp_caption[:1024])
                            else:
                                ok = send_evolution_text(contact, whatsapp_text[:4096])
                        state = "sent" if ok else "failed"
                        db.marketing_delivery_logs.update_one({"_id": log_result.inserted_id}, {"$set": {"status": state, "updated_at": now(), "error": None if ok else "Provider did not accept the message."}})
                        if ok: sent += 1
                        else: failed += 1
                    except Exception as exc:
                        safe_error = str(exc)[:300]
                        db.marketing_delivery_logs.update_one(
                            {"_id": log_result.inserted_id},
                            {"$set": {
                                "status": "failed",
                                "updated_at": now(),
                                "error": f"{type(exc).__name__}: {safe_error}",
                                "error_type": type(exc).__name__,
                            }},
                        )
                        failed += 1
            next_cursor = cursor + len(batch_ids)
            finished = next_cursor >= len(recipient_ids)
            next_status = ("completed" if failed == 0 else ("failed" if sent == 0 else "completed_with_failures")) if finished else "queued"
            db.marketing_message_jobs.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {
                "status": next_status, "cursor": next_cursor, "sent": sent, "failed": failed, "skipped": skipped,
                "completed_at": now() if finished else None, "updated_at": now(),
            }})
        except Exception as exc:
            db.marketing_message_jobs.update_one({"_id": job["_id"], "status": "sending"}, {"$set": {"status": "needs_review", "last_error": f"Processing stopped: {type(exc).__name__}", "updated_at": now()}})
            print("CUSTOM MARKETING JOB ERROR:", type(exc).__name__)


def marketing_email_scheduler_loop():
    while True:
        try:
            if db is not None:
                enabled = os.getenv("MARKETING_EMAIL_SCHEDULER_ENABLED", "false").strip().lower() == "true"
                if enabled:
                    run_due_marketing_email_campaigns()
                broadcast_enabled = os.getenv("MARKETING_BROADCAST_SCHEDULER_ENABLED", "true").strip().lower() == "true"
                if broadcast_enabled:
                    run_due_campaign_broadcasts()
                custom_enabled = os.getenv("CUSTOM_MARKETING_SCHEDULER_ENABLED", "true").strip().lower() == "true"
                if custom_enabled:
                    run_due_custom_marketing_messages()
        except Exception as exc:
            print("MARKETING SCHEDULER ERROR:", str(exc))
        # Short polling interval for one-off scheduled broadcasts. Render free services
        # may sleep; due jobs are picked up on the next scheduler run after wake-up.
        time.sleep(60)
# =========================================================
# SIGNUP OTP
# =========================================================

@app.post("/api/auth/signup/request-otp")
def signup_request_otp(x: Signup, request: Request):
    _require_allowed_auth_origin(request)
    email = str(x.email).strip().lower()
    name = x.name.strip()
    phone = x.phone.strip()
    rate_limit_or_429(f"signup-email:{email}", 5, 600)

    if not normalize_indian_mobile(phone):
        raise HTTPException(400, "Please enter a valid 10-digit Indian mobile number")
    if db.users.find_one({"email": email}) or db.users.find_one({
        "email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}
    }):
        raise HTTPException(409, "An account with this email already exists. Please login.")

    db.signup_otps.delete_many({"email": email})
    otp = f"{secrets.randbelow(1000000):06d}"
    created_at = now()
    insert_result = db.signup_otps.insert_one({
        "email": email,
        "name": name,
        "phone": phone,
        "otp_hash": otp_digest(email, otp),
        "verification_attempts": 0,
        "marketing_opt_in": x.marketing_opt_in,
        "expires_at": created_at + timedelta(minutes=10),
        "created_at": created_at,
        "used": False,
    })

    customer_name = html.escape(name or "Customer")
    email_html = f"""
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:32px;color:#173628;background:#fff">
      <div style="border:1px solid #e6eee8;border-radius:20px;padding:30px">
        <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:#98752f">AMMA HOME FOODS</div>
        <h2 style="margin:10px 0 8px;font-size:28px">Verify your email</h2>
        <p>Hello {customer_name},</p>
        <p>Thank you for creating an account with <b>Amma Home Foods</b>. Use this code to verify your email address.</p>
        <div style="margin:28px 0;padding:22px;text-align:center;background:#f3f7f3;border-radius:16px;border:1px solid #dfe9e1">
          <div style="font-size:12px;color:#6d7b72;letter-spacing:1px;margin-bottom:8px">YOUR VERIFICATION CODE</div>
          <div style="font-size:36px;font-weight:900;letter-spacing:9px;color:#173628">{otp}</div>
        </div>
        <p>This OTP expires in <b>10 minutes</b>.</p>
        <p style="font-size:13px;color:#718078">If you did not try to create an account, you can safely ignore this email.</p>
      </div>
    </div>
    """
    sent = send_resend_email(email, "Amma Home Foods — Verify Your Email", email_html)
    otp_message = f"Amma Home Foods: Your signup verification OTP is {otp}. It expires in 10 minutes. Do not share this OTP with anyone."
    whatsapp_sent = send_evolution_text(phone, otp_message)
    sms_sent = send_textbee_sms(phone, otp_message)
    if not sent or not whatsapp_sent or not sms_sent:
        db.signup_otps.delete_one({"_id": insert_result.inserted_id})
        raise HTTPException(502, "Could not send signup verification OTP. Please try again.")

    return {
        "ok": True,
        "message": "Verification OTP sent to your email, WhatsApp, and SMS.",
        "email": email,
        "expires_in": 600,
    }


# =========================================================
# RESEND SIGNUP OTP
# =========================================================

@app.post("/api/auth/signup/resend-otp")
def signup_resend_otp(x: Signup, request: Request):
    return signup_request_otp(x, request)


# =========================================================
# VERIFY SIGNUP OTP + CREATE ACCOUNT
# =========================================================

@app.post("/api/auth/signup/verify-otp")
def signup_verify_otp(x: SignupOTPVerify, request: Request, response: Response):
    _require_allowed_auth_origin(request)
    email = str(x.email).strip().lower()
    otp = str(x.otp).strip()
    current_time = now()
    if not otp.isdigit() or len(otp) != 6:
        raise HTTPException(400, "Enter a valid 6-digit OTP")

    record = db.signup_otps.find_one({
        "email": email,
        "used": False,
        "expires_at": {"$gt": current_time},
    })
    if not record:
        raise HTTPException(400, "Invalid or expired OTP")

    attempt = increment_otp_attempt(
        db.signup_otps, record["_id"], current_time, "verification_attempts"
    )
    if not attempt:
        raise HTTPException(429, "Too many incorrect OTP attempts. Request a new code.")

    expected_digest = otp_digest(email, otp)
    if not hmac.compare_digest(str(attempt.get("otp_hash", "")), expected_digest):
        raise HTTPException(400, "Invalid or expired OTP")

    if x.name.strip() != str(record.get("name") or "") or x.phone.strip() != str(record.get("phone") or ""):
        raise HTTPException(400, "Signup details changed. Request a new verification code.")

    if db.users.find_one({"email": email}) or db.users.find_one({
        "email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}
    }):
        raise HTTPException(409, "An account with this email already exists. Please login.")

    consumed = consume_otp(db.signup_otps, record["_id"], current_time, expected_digest)
    if not consumed:
        raise HTTPException(400, "OTP already used or expired")

    user = {
        "name": str(record.get("name") or "").strip(),
        "email": email,
        "phone": str(record.get("phone") or "").strip(),
        "password_hash": pwd.hash(x.password),
        "role": "customer",
        "provider": "email",
        "email_verified": True,
        "email_verified_at": now(),
        "phone_verified": False,
        "phone_verified_at": None,
        "created_at": now(),
        "last_login": now(),
        "marketing_opt_in": bool(record.get("marketing_opt_in", False)),
    }
    try:
        result = db.users.insert_one(user)
        user["_id"] = result.inserted_id
    except DuplicateKeyError:
        raise HTTPException(409, "An account with this email already exists. Please login.")
    except Exception as exc:
        print("SIGNUP USER CREATION ERROR:", type(exc).__name__)
        raise HTTPException(500, "Could not create your account. Request a new OTP and try again.")

    try:
        notify_account_change(user, "Welcome to Amma Home Foods", "Your account has been created successfully. Welcome to the Amma Home Foods family!")
    except Exception as exc:
        print("SIGNUP WELCOME NOTIFICATION ERROR:", type(exc).__name__)

    session_result = _issue_login_session(response, user, request)
    return {"ok": True, "message": "Account created successfully.", **session_result}


# =========================================================
# SECURITY, RATE LIMITING & DURABLE NOTIFICATION QUEUE
# =========================================================

ADMIN_ALERT_EMAIL = os.getenv("ADMIN_ALERT_EMAIL", "ammahomefoods02@gmail.com").strip()

RATE_LIMITS = {
    "/api/auth/login": (10, 60),
    "/api/auth/google": (10, 60),
    "/api/auth/signup/request-otp": (5, 600),
    "/api/auth/signup/resend-otp": (5, 600),
    "/api/auth/signup/verify-otp": (5, 600),
    "/api/auth/forgot-password": (5, 600),
    "/api/auth/verify-otp": (5, 600),
    "/api/auth/reset-password": (5, 600),
    "/api/auth/admin/2fa/setup": (5, 600),
    "/api/auth/admin/2fa/enable": (10, 300),
    "/api/auth/admin/2fa/verify": (10, 300),
    "/api/orders": (20, 60),
    "/api/contact": (3, 600),
}

def request_ip(request: Optional[Request]) -> str:
    if not request:
        return "unknown"
    peer_ip = request.client.host if request.client else "unknown"
    # Forwarded client-IP headers are attacker-controlled unless the immediate
    # network peer is explicitly trusted. Configure TRUSTED_PROXY_CIDRS only
    # with the published CIDRs of the proxy that directly connects to this app.
    trusted_proxy_cidrs = [
        item.strip()
        for item in os.getenv("TRUSTED_PROXY_CIDRS", "").split(",")
        if item.strip()
    ]
    return resolve_client_ip(
        peer_ip=peer_ip,
        forwarded_client_ip=request.headers.get("CF-Connecting-IP"),
        trusted_proxy_cidrs=trusted_proxy_cidrs,
    )

def rate_limit_or_429(key: str, limit: int, window_seconds: int, fail_closed: bool = False):
    # Use one atomic Redis counter across replicas when configured. If Redis is
    # unavailable, fall back to MongoDB; sensitive routes fail closed if both
    # protection stores are unavailable.
    if _catalog_redis is not None:
        try:
            redis_key = "ahf:rate-limit:" + key
            count = int(_catalog_redis.eval(
                "local n = redis.call('INCR', KEYS[1]); "
                "if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
                "return n",
                1, redis_key, int(window_seconds),
            ))
            if count > limit:
                raise HTTPException(429, "Too many requests. Please try again later.")
            return
        except HTTPException:
            raise
        except Exception as exc:
            print("REDIS RATE LIMITER FALLBACK:", type(exc).__name__)

    now_value = now()
    reset_value = now_value + timedelta(seconds=window_seconds)
    try:
        doc = db.rate_limits.find_one_and_update(
            {"_id": key},
            [{"$set": {
                "count": {"$cond": [
                    {"$gt": ["$reset_at", now_value]},
                    {"$add": [{"$ifNull": ["$count", 0]}, 1]},
                    1,
                ]},
                "reset_at": {"$cond": [
                    {"$gt": ["$reset_at", now_value]},
                    "$reset_at",
                    reset_value,
                ]},
            }}],
            upsert=True,
            return_document=__import__("pymongo").ReturnDocument.AFTER,
        )
        if int(doc.get("count", 1)) > limit:
            raise HTTPException(429, "Too many requests. Please try again later.")
    except HTTPException:
        raise
    except Exception as exc:
        print("RATE LIMITER ERROR:", type(exc).__name__)
        if fail_closed:
            raise HTTPException(503, "Request protection is temporarily unavailable. Please try again.")

def apply_rate_limit(request: Request):
    path = request.url.path.rstrip("/") or "/"
    rate_key_path = path
    method = request.method.upper()
    # Browser CORS preflight must reach CORSMiddleware and must not consume
    # the rate-limit budget of the actual request (for example password reset).
    if should_bypass_rate_limit(method):
        return
    fail_closed = (
        path.startswith("/api/auth/")
        or path == "/api/orders"
        or path == "/api/contact"
        or (method == "POST" and path.startswith("/api/orders/") and path.endswith("/verify-payment"))
    )
    if path.startswith("/api/orders/track/"):
        # All public tracking identifiers share one IP bucket to prevent
        # bypassing the limit by cycling through order numbers or AWBs.
        rule = (10, 60)
        rate_key_path = "/api/orders/track"
        fail_closed = True
    elif path in {"/api/auth/signup/request-otp", "/api/auth/signup/resend-otp"}:
        # Both endpoints share one IP bucket so alternating request/resend
        # cannot double the allowed OTP sends.
        rule = (5, 600)
        rate_key_path = "/api/auth/signup/otp"
    else:
        rule = RATE_LIMITS.get(path)
    if not rule and method == "POST" and path.startswith("/api/orders/") and path.endswith("/verify-payment"):
        rule = (10, 60)
    if not rule:
        return
    limit, window = rule
    rate_limit_or_429(f"ip:{request_ip(request)}:{rate_key_path}", limit, window, fail_closed=fail_closed)
    if path.startswith("/api/orders/track/"):
        tracking_identifier = path.rsplit("/", 1)[-1][:64]
        rate_limit_or_429(
            f"tracking-id:{tracking_identifier}",
            20,
            60,
            fail_closed=True,
        )

def enqueue_job(job_type: str, payload: dict, delay_seconds: int = 0, dedupe_key: str = ""):
    try:
        doc = {
            "type": job_type,
            "payload": payload,
            "status": "pending",
            "attempts": 0,
            "next_attempt_at": now() + timedelta(seconds=delay_seconds),
            "created_at": now(),
            "updated_at": now(),
        }
        if dedupe_key:
            doc["dedupe_key"] = dedupe_key

        db.notification_jobs.insert_one(doc)
        return True

    except __import__("pymongo").errors.DuplicateKeyError:
        # A duplicate is successful only when the existing job matches.
        if not dedupe_key:
            print("NOTIFICATION QUEUE ERROR: duplicate key without dedupe key")
            return False

        existing = db.notification_jobs.find_one({"dedupe_key": dedupe_key})

        if (
            existing
            and existing.get("type") == job_type
            and existing.get("payload") == payload
        ):
            return True

        print(
            "NOTIFICATION QUEUE DEDUPE CONFLICT:",
            {"job_type": job_type, "dedupe_key": dedupe_key},
        )
        return False

    except Exception as exc:
        print("NOTIFICATION QUEUE ENQUEUE ERROR:", type(exc).__name__, str(exc))
        return False

def security_event(event_type: str, request: Optional[Request] = None, detail: str = "", severity: str = "warning", dedup_key: str = ""):
    ip = request_ip(request)
    event = {
        "event_type": event_type,
        "severity": severity,
        "ip": ip,
        "detail": str(detail)[:3000],
        "created_at": now(),
    }
    try:
        db.security_events.insert_one(event)
        # Email alerts are deduplicated so a bot cannot turn a single incident
        # into hundreds of admin emails.
        key = dedup_key or f"{event_type}:{ip}"
        recent = db.security_alert_dedup.find_one({"_id": key})
        sent_at = as_utc_datetime((recent or {}).get("sent_at"))
        if sent_at is None or sent_at < now() - timedelta(minutes=15):
            db.security_alert_dedup.update_one(
                {"_id": key},
                {"$set": {"sent_at": now(), "event_type": event_type}},
                upsert=True,
            )
            enqueue_job("security_alert", {"event": event})
    except Exception as exc:
        print("SECURITY EVENT ERROR:", type(exc).__name__, str(exc))

def _order_admin_alert_html(order: dict) -> str:
    shipping = order.get("shipping") or {}
    items = order.get("items") or []
    rows = "".join(
        f"<tr><td>{html.escape(str(i.get('name','')))}<br><small>{html.escape(str(i.get('weight','')))} × {int(i.get('quantity',0))}</small></td>"
        f"<td align='right'>₹{float(i.get('price',0))*int(i.get('quantity',0)):,.2f}</td></tr>"
        for i in items
    )
    address = ", ".join(str(shipping.get(k,"")) for k in ("address","city","state","pincode") if shipping.get(k))
    return f"""
<!doctype html><html><body style='font-family:Arial;background:#f4f6f3;padding:20px'>
<div style='max-width:700px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #dfe7df'>
<div style='background:#174c35;color:#fff;padding:22px'><h2 style='margin:0'>NEW ORDER RECEIVED</h2><div style='margin-top:5px'>Amma Home Foods Admin Alert</div></div>
<div style='padding:24px;color:#20372a'>
<h3 style='margin-top:0'>Order {html.escape(str(order.get('order_number','')))}</h3>
<table width='100%' cellpadding='7'><tr><td><b>Customer</b></td><td>{html.escape(str(order.get('customer_name','')))}</td></tr>
<tr><td><b>Email</b></td><td>{html.escape(str(order.get('email','')))}</td></tr>
<tr><td><b>Phone</b></td><td>{html.escape(str(order.get('phone','')))}</td></tr>
<tr><td><b>Payment</b></td><td>{html.escape(str(order.get('payment_method','')).upper())} / {html.escape(str(order.get('payment_status','')).upper())}</td></tr>
<tr><td><b>Status</b></td><td>{html.escape(str(order.get('status','')).replace('_',' ').title())}</td></tr>
<tr><td><b>Placed At</b></td><td>{html.escape(now_ist_text(order.get('created_at')))}</td></tr>
<tr><td><b>User ID</b></td><td>{html.escape(str(order.get('user_id','')))}</td></tr>
<tr><td><b>Delivery Address</b></td><td>{html.escape(address)}</td></tr></table>
<h3>Items</h3><table width='100%' cellpadding='8' style='border-collapse:collapse'>{rows}</table>
<hr><table width='100%' cellpadding='7'><tr><td>Subtotal</td><td align='right'>₹{float(order.get('subtotal',0)):,.2f}</td></tr>
<tr><td>Delivery</td><td align='right'>₹{float(order.get('delivery_charge',0)):,.2f}</td></tr>
<tr><td>Coupon</td><td align='right'>{html.escape(str((order.get('coupon') or {}).get('code','') or 'None'))}</td></tr>
<tr><td><b>Total</b></td><td align='right'><b>₹{float(order.get('total',0)):,.2f}</b></td></tr></table>
<p style='margin-top:24px;color:#68766d'>This alert was generated from the saved MongoDB order document.</p>
</div></div></body></html>"""

def send_admin_order_alert_html(order: dict) -> bool:
    if not ADMIN_ALERT_EMAIL or order.get("admin_order_alert_sent") is True:
        return True
    key = os.getenv("RESEND_API_KEY", "").strip()
    if not key:
        return False
    try:
        response = requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
            json={
                "from": get_resend_sender("orders"),
                "to": [ADMIN_ALERT_EMAIL],
                "subject": f"Amma Home Foods — NEW ORDER {order.get('order_number','')} — ₹{float(order.get('total',0)):,.2f}",
                "html": _order_admin_alert_html(order),
            },
            timeout=15,
        )
        if response.ok:
            db.orders.update_one({"_id": order["_id"], "admin_order_alert_sent": {"$ne": True}}, {"$set": {"admin_order_alert_sent": True, "admin_order_alert_sent_at": now()}})
            return True
        print(
            "ADMIN ORDER EMAIL ERROR:",
            {"status_code": response.status_code},
        )
    except Exception as exc:
        print(
            "ADMIN ORDER EMAIL ERROR:",
            {"error_type": type(exc).__name__},
        )
    return False

def _process_notification_job(job: dict) -> bool:
    typ = job.get("type")
    payload = job.get("payload") or {}
    if typ in {"order_confirmation", "admin_order_alert"}:
        oid = payload.get("order_id")
        try:
            order = db.orders.find_one({"_id": __import__("bson").ObjectId(str(oid))})
        except Exception:
            order = None
        if not order:
            return True
        if typ == "admin_order_alert":
            return send_admin_order_alert_html(order)
        email_ok = True
        if not order.get("email"):
            # WhatsApp guest orders may intentionally omit email; do not retry an absent channel.
            email_ok = True
        elif not order.get("confirmation_email_sent"):
            result = send_email(order, payload.get("email_kind", "order_confirmation"))
            email_ok = bool(result.get("sent"))
            if not email_ok:
                job["last_error"] = str(
                    result.get("error") or result.get("reason") or "Email delivery failed"
                )[:200]
            if email_ok:
                db.orders.update_one({"_id": order["_id"], "confirmation_email_sent": {"$ne": True}}, {"$set": {"confirmation_email_sent": True, "confirmation_email_sent_at": now()}})
        whatsapp_ok = send_order_confirmation_whatsapp(order)

        sms_ok = order.get("order_confirmation_sms_sent") is True
        if not sms_ok and not os.getenv("TEXTBEE_API_KEY", "").strip():
            # SMS is optional; WhatsApp and email remain the primary order channels.
            sms_ok = True
        if not sms_ok:
            sms_ok = send_order_sms(order, str(order.get("status") or "confirmed"))
            if sms_ok:
                db.orders.update_one(
                    {"_id": order["_id"]},
                    {"$set": {
                        "order_confirmation_sms_sent": True,
                        "order_confirmation_sms_sent_at": now(),
                    }},
                )

        return email_ok and whatsapp_ok and sms_ok
    if typ in {"whatsapp_inbound", "event_admin_alert"}:
        handler = WHATSAPP_AUTOMATION_HANDLERS.get(
            "process_whatsapp_inbound_job" if typ == "whatsapp_inbound" else "process_event_admin_alert_job"
        )
        if not callable(handler):
            print("NOTIFICATION JOB FAILED: automation handler unavailable", repr(typ))
            return False
        return bool(handler(payload))
    if typ == "security_alert":
        event = payload.get("event") or {}
        body = "\n".join([
            f"Event: {event.get('event_type','')}",
            f"Severity: {event.get('severity','')}",
            f"IP: {event.get('ip','')}",
            f"Time (IST): {now_ist_text(event.get('created_at'))}",
            f"Details: {event.get('detail','')}",
        ])
        return send_notification_email(
            ADMIN_ALERT_EMAIL,
            "Amma Home Foods — Security Alert",
            "Suspicious activity detected",
            body,
            purpose="system_alerts",
        )
    print("NOTIFICATION JOB FAILED: unsupported job type", repr(typ))
    return False

def recover_stale_notification_jobs(max_attempts: int = 8) -> None:
    """Recover stale notification jobs without retrying exhausted jobs."""
    stale_cutoff = now() - timedelta(minutes=10)
    jobs = db.notification_jobs.find({
        "status": "processing",
        "locked_at": {"$lt": stale_cutoff},
    })

    for job in jobs:
        attempts = int(job.get("attempts", 0))
        last_error = job.get("last_error") or "stale processing lock; retry limit reached"

        if attempts >= max_attempts:
            db.notification_jobs.update_one(
                {
                    "_id": job["_id"],
                    "status": "processing",
                    "locked_at": {"$lt": stale_cutoff},
                },
                {"$set": {
                    "status": "dead",
                    "last_error": last_error,
                    "updated_at": now(),
                }},
            )
        else:
            db.notification_jobs.update_one(
                {
                    "_id": job["_id"],
                    "status": "processing",
                    "locked_at": {"$lt": stale_cutoff},
                },
                {"$set": {
                    "status": "pending",
                    "next_attempt_at": now(),
                    "updated_at": now(),
                }},
            )


def notification_worker_loop():
    while True:
        try:
            recover_stale_notification_jobs(
                max_attempts=int(os.getenv("NOTIFICATION_MAX_ATTEMPTS", "8"))
            )
            job = db.notification_jobs.find_one_and_update(
                {"status":"pending", "next_attempt_at":{"$lte":now()}},
                {"$set":{"status":"processing", "locked_at":now(), "updated_at":now()}, "$inc":{"attempts":1}},
                sort=[("created_at", ASCENDING)],
                return_document=__import__("pymongo").ReturnDocument.AFTER,
            )
            if not job:
                time.sleep(1.5)
                continue
            try:
                ok = _process_notification_job(job)
            except Exception as exc:
                error_text = f"Processing failed: {type(exc).__name__}"
                job["last_error"] = error_text
                print("NOTIFICATION JOB PROCESSING ERROR:", error_text)
                try:
                    db.notification_jobs.update_one(
                        {"_id": job["_id"]},
                        {"$set": {"last_error": error_text, "updated_at": now()}}
                    )
                except Exception as record_exc:
                    print(
                        "NOTIFICATION JOB ERROR RECORD FAILED:",
                        type(record_exc).__name__
                    )
                ok = False
            if ok:
                db.notification_jobs.update_one({"_id":job["_id"]}, {"$set":{"status":"done","completed_at":now(),"updated_at":now()}})
            else:
                attempts = int(job.get("attempts",1))
                if attempts >= int(os.getenv("NOTIFICATION_MAX_ATTEMPTS","8")):
                    terminal_error = job.get("last_error") or "max attempts reached"
                    db.notification_jobs.update_one(
                        {"_id": job["_id"]},
                        {"$set": {
                            "status": "dead",
                            "last_error": terminal_error,
                            "updated_at": now()
                        }}
                    )
                else:
                    delay = min(3600, 2 ** min(attempts, 10))
                    db.notification_jobs.update_one(
                        {"_id": job["_id"]},
                        {"$set": {
                            "status": "pending",
                            "last_error": str(job.get("last_error") or "Notification delivery failed")[:200],
                            "next_attempt_at": now() + timedelta(seconds=delay),
                            "updated_at": now(),
                        }},
                    )
        except Exception as exc:
            print("NOTIFICATION WORKER ERROR:", type(exc).__name__)
            time.sleep(2)

# =========================================================
# NORMAL LOGIN
# =========================================================

@app.post("/api/auth/login")
def login(x: Login, request: Request, response: Response):
    _require_allowed_auth_origin(request)
    email = str(x.email).strip().lower()

    user = db.users.find_one({"email": email}) or db.users.find_one({
        "email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}
    })

    if not user:
        security_event("login_unknown_account", request, f"Login attempted for {email}", "warning", f"login:{request_ip(request)}:{email}")
        raise HTTPException(401, "Invalid email or password")

    password_hash = user.get("password_hash", "")

    if not password_hash:
        raise HTTPException(
            status_code=401,
            detail="This account does not have a password login. Try Google."
        )

    try:
        valid = pwd.verify(
            x.password,
            password_hash
        )
    except Exception:
        valid = False

    if not valid:
        security_event("login_failed", request, f"Invalid password for {email}", "warning", f"login:{request_ip(request)}:{email}")
        raise HTTPException(401, "Invalid email or password")

    db.users.update_one(
        {"_id": user["_id"]},
        {
            "$set": {
                "last_login": now()
            }
        }
    )

    user = db.users.find_one({
        "_id": user["_id"]
    })

    try:
        notify_account_change(user, "New login to your account", "A successful login was detected on your Amma Home Foods account.")
    except Exception as exc:
        print("LOGIN NOTIFICATION ERROR:", str(exc))

    if user.get("role") == "admin":
        if not user.get("admin_2fa_enabled"):
            return {
                "setup_required": True,
                "setup_token": temporary_token_for(user, "admin_2fa_setup", 10),
                "user": clean_doc(user),
            }
        return {
            "requires_2fa": True,
            "challenge_token": temporary_token_for(user, "admin_2fa_challenge", 5),
            "user": clean_doc(user),
        }

    return _issue_login_session(response, user, request)


# =========================================================
# GOOGLE LOGIN
# =========================================================

@app.post("/api/auth/google")
def google(x: GoogleLogin, request: Request, response: Response):
    _require_allowed_auth_origin(request)
    try:
        info = id_token.verify_oauth2_token(
            x.credential,
            google_requests.Request(),
            os.getenv("GOOGLE_CLIENT_ID")
        )
    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Invalid Google credential"
        )

    email = str(info.get("email", "")).strip().lower()

    if not email:
        raise HTTPException(
            status_code=400,
            detail="Google account has no email"
        )

    if info.get("email_verified") is not True:
        raise HTTPException(
            status_code=401,
            detail="Google email is not verified"
        )

    # IMPORTANT:
    # Find the existing MongoDB account first.
    u = db.users.find_one({"email": email}) or db.users.find_one({
        "email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}
    })

    if u:
        # Existing account = SAME PERSON
        db.users.update_one(
            {"_id": u["_id"]},
            {
                "$set": {
                    "last_login": now()
                }
            }
        )

        u = db.users.find_one({
            "_id": u["_id"]
        })

    else:
        # Completely new Google user
        u = {
            "name": info.get("name") or "Google Customer",
            "email": email,
            "phone": "",
            "password_hash": pwd.hash(
                secrets.token_urlsafe(32)
            ),
            "role": "customer",
            "provider": "google",
            "marketing_opt_in": False,
            "created_at": now(),
            "last_login": now(),
        }

        result = db.users.insert_one(u)
        u["_id"] = result.inserted_id

    try:
        notify_account_change(u, "Google login successful", "Your Amma Home Foods account was accessed successfully using Google sign-in.")
    except Exception as exc:
        print("GOOGLE LOGIN NOTIFICATION ERROR:", str(exc))

    if u.get("role") == "admin":
        if not u.get("admin_2fa_enabled"):
            return {
                "setup_required": True,
                "setup_token": temporary_token_for(u, "admin_2fa_setup", 10),
                "user": clean_doc(u),
            }
        return {
            "requires_2fa": True,
            "challenge_token": temporary_token_for(u, "admin_2fa_challenge", 5),
            "user": clean_doc(u),
        }

    return _issue_login_session(response, u, request)

# =========================================================
# ADMIN AUTHENTICATOR (GOOGLE AUTHENTICATOR / TOTP)
# =========================================================
class Admin2FAEnableIn(BaseModel):
    setup_token: str
    code: str

class Admin2FAVerifyIn(BaseModel):
    challenge_token: str
    code: str

def _admin_from_temp(token: str, purpose: str):
    payload = decode_temporary_token(token, purpose)
    if payload.get("role") != "admin":
        raise HTTPException(403, "Admin access denied")
    try:
        u = db.users.find_one({"_id": __import__("bson").ObjectId(payload["sub"]), "role":"admin"})
    except Exception:
        u = None
    if not u:
        raise HTTPException(401, "Admin account not found")
    if purpose == "admin_2fa_challenge" and not challenge_is_active(
        db.admin_auth_challenges, payload.get("jti"), u["_id"], now()
    ):
        raise HTTPException(401, "Invalid or expired security session")
    return u

def _qr_data_uri(otpauth_url: str) -> str:
    qr = qrcode.QRCode(version=None, box_size=8, border=4)
    qr.add_data(otpauth_url)
    qr.make(fit=True)
    image = qr.make_image()
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

@app.post("/api/auth/admin/2fa/setup")
def admin_2fa_setup(request: Request, setup_token: str = Body(..., embed=True)):
    u = _admin_from_temp(setup_token, "admin_2fa_setup")
    secret = pyotp.random_base32()
    db.users.update_one({"_id":u["_id"]}, {"$set":{"admin_2fa_pending_secret":secret, "admin_2fa_setup_started_at":now()}})
    issuer = "Amma Home Foods"
    label = f"{issuer}:{u.get('email','admin')}"
    otpauth = pyotp.TOTP(secret).provisioning_uri(name=label, issuer_name=issuer)
    return {"ok":True, "qr_data_uri":_qr_data_uri(otpauth), "secret":secret, "issuer":issuer, "account":u.get("email","")}

@app.post("/api/auth/admin/2fa/enable")
def admin_2fa_enable(x: Admin2FAEnableIn, request: Request, response: Response):
    _require_allowed_auth_origin(request)
    u = _admin_from_temp(x.setup_token, "admin_2fa_setup")
    secret = str(u.get("admin_2fa_pending_secret") or "").strip()
    if not secret or not pyotp.TOTP(secret).verify(str(x.code).strip(), valid_window=1):
        security_event("admin_2fa_setup_failed", request, f"Failed authenticator setup for {u.get('email','admin')}", "critical", f"admin2fa-setup:{request_ip(request)}")
        raise HTTPException(401, "Invalid authenticator code")
    recovery_codes = [secrets.token_hex(4).upper() for _ in range(8)]
    recovery_hashes = [pwd.hash(c) for c in recovery_codes]
    db.users.update_one({"_id":u["_id"]}, {"$set":{"admin_2fa_enabled":True,"admin_2fa_secret":secret,"admin_2fa_recovery_hashes":recovery_hashes,"admin_2fa_enabled_at":now()}, "$unset":{"admin_2fa_pending_secret":"","admin_2fa_setup_started_at":""}})
    latest = db.users.find_one({"_id":u["_id"]})
    security_event("admin_2fa_enabled", request, "Authenticator-based admin 2FA enabled", "info", f"admin2fa-enabled:{u['_id']}")
    return {"ok":True, **_issue_login_session(response, latest, request), "recovery_codes":recovery_codes,"warning":"Save these recovery codes securely. They are shown only once."}

@app.post("/api/auth/admin/2fa/verify")
def admin_2fa_verify(x: Admin2FAVerifyIn, request: Request, response: Response):
    _require_allowed_auth_origin(request)
    u = _admin_from_temp(x.challenge_token, "admin_2fa_challenge")
    code = str(x.code).strip().replace(" ", "")
    valid = False
    secret = str(u.get("admin_2fa_secret") or "").strip()
    if secret:
        valid = pyotp.TOTP(secret).verify(code, valid_window=1)
    if not valid:
        hashes = u.get("admin_2fa_recovery_hashes") or []
        for idx, stored in enumerate(hashes):
            try:
                if pwd.verify(code.upper(), stored):
                    valid = True
                    hashes.pop(idx)
                    db.users.update_one({"_id":u["_id"]}, {"$set":{"admin_2fa_recovery_hashes":hashes}})
                    break
            except Exception:
                pass
    if not valid:
        security_event("admin_2fa_failed", request, f"Invalid authenticator code for {u.get('email','admin')}", "critical", f"admin2fa:{request_ip(request)}:{u['_id']}")
        raise HTTPException(401, "Invalid authenticator code")
    challenge_payload = decode_temporary_token(x.challenge_token, "admin_2fa_challenge")
    if not consume_challenge(
        db.admin_auth_challenges, challenge_payload.get("jti"), u["_id"], now()
    ):
        raise HTTPException(401, "Invalid or already used security session")
    db.users.update_one({"_id":u["_id"]}, {"$set":{"last_login":now(),"admin_2fa_last_verified_at":now()}})
    latest = db.users.find_one({"_id":u["_id"]})
    try:
        notify_account_change(latest, "Admin login successful", "Your administrator account completed a successful authenticator verification.")
    except Exception as exc:
        print("ADMIN LOGIN NOTIFICATION ERROR:", str(exc))
    return _issue_login_session(response, latest, request)

@app.post("/api/auth/csrf/recover")
def recover_csrf(request: Request):
    """Issue an additional CSRF token for an existing valid browser session."""
    _require_allowed_auth_origin(request)
    raw_session = request.cookies.get(SESSION_COOKIE_NAME) or request.cookies.get("ahf_session")
    if not raw_session:
        raise HTTPException(401, "Please sign in again.")

    current_time = now()
    session = db.sessions.find_one({
        "token_hash": _hash_secret(raw_session),
        "revoked_at": None,
        "expires_at": {"$gt": current_time},
        "last_activity_at": {"$gt": current_time - timedelta(minutes=SESSION_IDLE_MINUTES)},
    })
    if not session:
        raise HTTPException(401, "Session expired. Please sign in again.")

    try:
        user_id = __import__("bson").ObjectId(session["user_id"])
    except Exception:
        raise HTTPException(401, "Invalid session. Please sign in again.")

    if not db.users.find_one({"_id": user_id}):
        raise HTTPException(401, "Account not found. Please sign in again.")

    csrf_token = secrets.token_urlsafe(32)
    result = db.sessions.update_one(
        {
            "_id": session["_id"],
            "revoked_at": None,
            "expires_at": {"$gt": current_time},
            "last_activity_at": {"$gt": current_time - timedelta(minutes=SESSION_IDLE_MINUTES)},
        },
        {
            "$push": {
                "csrf_hashes": {
                    "$each": [_hash_secret(csrf_token)],
                    "$slice": -10,
                }
            },
            "$set": {"last_activity_at": current_time},
        },
    )
    if result.matched_count != 1:
        raise HTTPException(401, "Session expired. Please sign in again.")
    return {"csrf_token": csrf_token}


# =========================================================
# CURRENT USER
# =========================================================

@app.get("/api/auth/me")
def me(request: Request, u=Depends(auth)):
    # Do not rotate the CSRF token on every /me request: the stored hash
    # cannot recover the original token. Keep the session valid and require
    # a fresh login if the browser no longer has its CSRF token.
    return {"user": clean_doc(u)}


class PhoneUpdateIn(BaseModel):
    phone: str = Field(min_length=10, max_length=15)
class MarketingConsentIn(BaseModel):
    marketing_opt_in: bool

@app.put("/api/auth/marketing-consent")
def update_marketing_consent(
    x: MarketingConsentIn,
    u=Depends(auth),
):
    """Update the signed-in customer's marketing consent."""
    if u.get("role") != "customer":
        raise HTTPException(
            status_code=403,
            detail="Customer account required",
        )

    updated_at = now()

    result = db.users.update_one(
        {"_id": u["_id"], "role": "customer"},
        {
            "$set": {
                "marketing_opt_in": x.marketing_opt_in,
                "marketing_consent_updated_at": updated_at,
            }
        },
    )

    if result.matched_count != 1:
        raise HTTPException(
            status_code=404,
            detail="Customer account not found",
        )

    return {
        "ok": True,
        "marketing_opt_in": x.marketing_opt_in,
        "message": (
            "Marketing preferences updated successfully."
        ),
    }


def _decode_marketing_unsubscribe_token(token: str):
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        if payload.get("purpose") != "marketing_unsubscribe" or payload.get("role") != "customer":
            raise ValueError("wrong token purpose")
        from bson import ObjectId
        user_id = ObjectId(payload.get("sub", ""))
        email = str(payload.get("email") or "").strip()
        if not email:
            raise ValueError("email claim missing")
        return user_id, email
    except Exception:
        raise HTTPException(status_code=400, detail="This unsubscribe link is invalid or expired. Please update marketing preferences in your account.")


@app.get("/api/auth/marketing-unsubscribe", response_class=HTMLResponse)
def marketing_unsubscribe_page(token: str):
    # GET only displays confirmation; email security scanners must not opt users out automatically.
    _decode_marketing_unsubscribe_token(token)
    safe_token = html.escape(token, quote=True)
    return HTMLResponse(
        "<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>Marketing preferences</title><body style='font-family:Arial,sans-serif;max-width:560px;margin:48px auto;padding:24px;color:#24372b'>"
        "<h1>Unsubscribe from promotional emails</h1><p>Confirm below to stop marketing emails from Amma Home Foods. This will not affect order or account messages.</p>"
        f"<form method='post' action='/api/auth/marketing-unsubscribe?token={safe_token}'><button type='submit' style='padding:12px 20px;background:#245b3d;color:white;border:0;border-radius:8px'>Confirm unsubscribe</button></form>"
        "</body></html>",
        status_code=200,
    )


@app.post("/api/auth/marketing-unsubscribe", response_class=HTMLResponse)
def marketing_unsubscribe_confirm(token: str):
    user_id, email = _decode_marketing_unsubscribe_token(token)
    result = db.users.update_one(
        {"_id": user_id, "role": "customer", "email": email},
        {"$set": {"marketing_opt_in": False, "marketing_consent_updated_at": now()}},
    )
    if result.matched_count != 1:
        raise HTTPException(status_code=400, detail="This unsubscribe link is no longer valid. Please update marketing preferences in your account.")
    return HTMLResponse(
        "<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>Unsubscribed</title><body style='font-family:Arial,sans-serif;max-width:560px;margin:48px auto;padding:24px;color:#24372b'>"
        "<h1>You are unsubscribed</h1><p>Marketing emails from Amma Home Foods have been turned off for this account. Order and account-related messages may still be sent.</p>"
        "</body></html>",
        status_code=200,
    )

@app.put("/api/auth/phone")
def update_account_phone(x: PhoneUpdateIn, u=Depends(auth)):
    """
    Change the customer's primary mobile number and synchronize all
    customer-owned contact data so stale address/order phone numbers
    cannot be used for future notifications or regenerated PDFs.
    """
    new_phone = re.sub(r"\D", "", str(x.phone or ""))
    if len(new_phone) == 12 and new_phone.startswith("91"):
        new_phone = new_phone[2:]

    if not re.fullmatch(r"[6-9]\d{9}", new_phone):
        raise HTTPException(400, "Please enter a valid 10-digit Indian mobile number")

    old_phone = str(u.get("phone") or "").strip()
    if old_phone and normalize_indian_mobile(old_phone) == normalize_indian_mobile(new_phone):
        raise HTTPException(400, "Please enter a different mobile number")

    duplicate = db.users.find_one(
        {"phone": new_phone, "_id": {"$ne": u["_id"]}}
    )
    if duplicate:
        raise HTTPException(
            409,
            "This mobile number is already linked to another account",
        )

    changed_at = now()

    # Account phone is the single source of truth.
    db.users.update_one(
        {"_id": u["_id"]},
        {"$set": {"phone": new_phone, "updated_at": changed_at}},
    )

    # Synchronize every saved address owned by this account.
    db.addresses.update_many(
        {"user_id": u["_id"]},
        {"$set": {"phone": new_phone, "updated_at": changed_at}},
    )

    # Synchronize every existing order. Both fields are updated because
    # different PDF/order views can read either the top-level or shipping phone.
    db.orders.update_many(
        {"user_id": u["_id"]},
        {
            "$set": {
                "phone": new_phone,
                "shipping.phone": new_phone,
                "updated_at": changed_at,
            }
        },
    )

    updated = db.users.find_one({"_id": u["_id"]}) or u

    send_notification_email(
        str(updated.get("email") or ""),
        "Amma Home Foods — Mobile Number Updated",
        "Mobile number updated successfully",
        f"Hello {updated.get('name') or 'Customer'},\n\n"
        f"Your Amma Home Foods account mobile number has been updated successfully.\n\n"
        f"New mobile number: +91 {new_phone}\n\n"
        "Your saved delivery addresses and existing order contact numbers "
        "have also been synchronized automatically.\n\n"
        "If you did not make this change, please contact Amma Home Foods immediately.",
    )

    send_account_whatsapp(
        new_phone,
        "AMMA HOME FOODS\n\n"
        "MOBILE NUMBER UPDATED\n\n"
        f"Your account mobile number is now +91 {new_phone}.\n\n"
        "Your saved delivery addresses and existing order contact numbers "
        "have also been updated automatically.\n\n"
        "If you did not make this change, please contact Amma Home Foods immediately.",
    )

    if old_phone and normalize_indian_mobile(old_phone) != normalize_indian_mobile(new_phone):
        send_account_whatsapp(
            old_phone,
            "AMMA HOME FOODS\n\n"
            "SECURITY ALERT\n\n"
            "Your account mobile number was changed. "
            "If you did not make this change, please contact Amma Home Foods immediately.",
        )

    return clean_doc(updated)


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, u=Depends(auth)):
    authorization = request.headers.get("authorization", "")
    if authorization.startswith("Bearer "):
        bearer = authorization[7:].strip()
        if bearer:
            db.sessions.update_one(
                {"token_hash": _hash_secret(bearer), "mobile_bearer": True, "revoked_at": None},
                {"$set": {"revoked_at": now()}},
            )
    raw_session = request.cookies.get(SESSION_COOKIE_NAME) or request.cookies.get("ahf_session")
    if raw_session:
        db.sessions.update_one({"token_hash": _hash_secret(raw_session), "revoked_at": None}, {"$set": {"revoked_at": now()}})
    response.delete_cookie(SESSION_COOKIE_NAME, path="/", secure=IS_PRODUCTION, httponly=True, samesite="lax")
    response.delete_cookie("ahf_session", path="/", httponly=True, samesite="lax")
    try:
        notify_account_change(u, "Logged out successfully", "You have successfully logged out of your Amma Home Foods account.")
    except Exception as exc:
        print("LOGOUT NOTIFICATION ERROR:", str(exc))
    return {"ok": True, "message": "Logged out successfully."}


class AccountDeletionIn(BaseModel):
    confirmation: Literal["DELETE"]


@app.post("/api/auth/account/delete")
def delete_customer_account(
    payload: AccountDeletionIn,
    request: Request,
    response: Response,
    u=Depends(auth),
):
    """
    Permanently delete a customer account and its directly identifying profile data.
    Completed order records are retained only as anonymized transaction records.
    Active orders must be completed or cancelled before deletion can proceed.
    """
    if u.get("role") != "customer":
        raise HTTPException(403, "Only customer accounts can be deleted here.")
    if payload.confirmation != "DELETE":
        raise HTTPException(400, "Account deletion confirmation is required.")

    user_id = u["_id"]
    owner_ids = [user_id, str(user_id)]
    email = str(u.get("email") or "").strip().lower()
    active_order = db.orders.find_one({
        "user_id": {"$in": owner_ids},
        "status": {"$in": [
            "pending", "payment_pending", "confirmed", "processing",
            "packed", "ready_to_ship", "shipped", "out_for_delivery",
        ]},
    }, {"_id": 1, "order_number": 1, "status": 1})
    if active_order:
        raise HTTPException(
            409,
            "Your account cannot be deleted while an order is being processed or delivered. "
            "Wait until the order is delivered or cancelled, then submit the deletion request again.",
        )

    deleted_at = now()

    # Revoke every browser and Android session before removing the account.
    db.sessions.update_many(
        {"user_id": str(user_id), "revoked_at": None},
        {"$set": {"revoked_at": deleted_at, "revocation_reason": "account_deleted"}},
    )
    db.sessions.delete_many({"user_id": str(user_id)})

    # Remove saved delivery details, device identifiers, notifications and marketing history.
    db.addresses.delete_many({"user_id": {"$in": owner_ids}})
    if email:
        db.signup_otps.delete_many({"email": email})
        db.password_otps.delete_many({"email": email})
    db.android_push_tokens.delete_many({"user_id": {"$in": owner_ids}})
    db.android_push_deliveries.delete_many({"user_id": {"$in": owner_ids}})
    db.customer_notifications.delete_many({"user_id": {"$in": owner_ids}})
    db.marketing_delivery_logs.delete_many({
        "$or": [{"customer_id": user_id}, {"customer_id": str(user_id)}, {"user_id": user_id}, {"user_id": str(user_id)}],
    })
    db.marketing_message_jobs.update_many(
        {"customer_ids": {"$in": owner_ids}},
        {
            "$pull": {"customer_ids": {"$in": owner_ids}},
            "$unset": {f"message_overrides.{user_id}": ""},
        },
    )

    # Remove email delivery logs that identify this customer's address.
    if email:
        db.email_logs.delete_many({"$or": [
            {"email": email}, {"to": email}, {"recipient": email},
            {"recipient_email": email},
        ]})
        db.campaign_email_deliveries.delete_many({"recipient_email": email})

    # Preserve legally/financially necessary completed transaction details,
    # but remove the account link and customer-identifying delivery/contact fields.
    db.orders.update_many(
        {"user_id": {"$in": owner_ids}},
        {
            "$set": {
                "user_id": None,
                "customer_name": "Deleted Customer",
                "email": "",
                "phone": "",
                "shipping": {
                    "name": "Deleted Customer",
                    "phone": "",
                    "address": "",
                    "city": "",
                    "state": "",
                    "pincode": "",
                },
                "account_deleted_at": deleted_at,
                "account_data_anonymized": True,
            },
            "$unset": {
                "customer_email": "",
                "customer_phone": "",
                "customer_address": "",
                "billing_address": "",
                "shipping_address": "",
                "invoice_email": "",
                "delivery_instructions": "",
                "notes": "",
            },
        },
    )

    # Delete the customer record last so a partial cleanup does not leave an
    # inaccessible account that can no longer authenticate for a retry.
    result = db.users.delete_one({"_id": user_id, "role": "customer"})
    if result.deleted_count != 1:
        raise HTTPException(409, "The customer account could not be deleted. Please contact support.")

    response.delete_cookie(SESSION_COOKIE_NAME, path="/", secure=IS_PRODUCTION, httponly=True, samesite="lax")
    response.delete_cookie("ahf_session", path="/", httponly=True, samesite="lax")
    security_event(
        "customer_account_deleted",
        request,
        "Customer account and directly identifying profile data deleted; completed orders anonymized.",
        "info",
        f"account-deleted:{user_id}",
    )
    return {
        "ok": True,
        "message": "Your Amma Home Foods account has been deleted. Completed transaction records may be retained in anonymized form where required by law.",
    }


# =========================================================
# FORGOT PASSWORD — SEND OTP
# =========================================================

@app.post("/api/auth/forgot-password")
def forgot_password(x: ForgotPasswordIn):
    email = str(x.email).strip().lower()
    user = db.users.find_one({"email": email})

    # Do not reveal whether an account exists.
    if not user:
        return {
            "ok": True,
            "message": "If an account exists for this email, a verification OTP has been sent.",
        }

    otp = f"{secrets.randbelow(1000000):06d}"
    created_at = now()
    expires_at = created_at + timedelta(minutes=10)
    customer_name = html.escape(str(user.get("name") or "Customer")[:120])
    email_html = f"""
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:32px;color:#173628">
      <div style="border:1px solid #e6eee8;border-radius:20px;padding:30px">
        <div style="font-size:13px;font-weight:800;letter-spacing:2px;color:#98752f">AMMA HOME FOODS</div>
        <h2>Password Reset</h2>
        <p>Hello {customer_name},</p>
        <p>Use the verification code below to reset your password.</p>
        <div style="margin:25px 0;padding:22px;text-align:center;background:#f3f7f3;border-radius:16px">
          <div style="font-size:36px;font-weight:900;letter-spacing:9px">{otp}</div>
        </div>
        <p>This OTP expires in <b>10 minutes</b>.</p>
        <p>If you did not request this change, you can ignore this email.</p>
      </div>
    </div>
    """
    record = {
        "email": email,
        "otp_hash": otp_digest(email, otp),
        "verification_attempts": 0,
        "expires_at": expires_at,
        "created_at": created_at,
        "used": False,
    }

    phone = str(user.get("phone") or "").strip()
    supplementary = []
    if phone:
        otp_message = (
            f"Amma Home Foods: Your password reset OTP is {otp}. "
            "It expires in 10 minutes. Do not share this OTP with anyone."
        )
        supplementary = [
            lambda: send_evolution_text(phone, otp_message),
            lambda: send_textbee_sms(phone, otp_message),
        ]

    try:
        delivery = issue_password_reset_otp(
            db.password_otps,
            record,
            lambda: send_resend_email(
                email,
                "Amma Home Foods — Password Reset OTP",
                email_html,
                purpose="security",
            ),
            supplementary,
        )
    except PasswordResetEmailDeliveryError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail="Could not send password recovery email. Please try again.",
        )

    print(
        "PASSWORD RESET OTP DELIVERY",
        {
            "email": "accepted",
            "whatsapp": delivery["supplementary"][0] if len(delivery["supplementary"]) > 0 else None,
            "sms": delivery["supplementary"][1] if len(delivery["supplementary"]) > 1 else None,
        },
    )
    return {
        "ok": True,
        "message": "A password reset verification code has been sent to your registered email.",
    }

# =========================================================
# VERIFY PASSWORD OTP
# =========================================================

@app.post("/api/auth/verify-otp")
def verify_password_otp(
    email: str = Body(...),
    otp: str = Body(...)
):

    email = str(email).strip().lower()
    otp = str(otp).strip()

    if not email:
        raise HTTPException(
            status_code=400,
            detail="Email is required"
        )

    if not otp.isdigit() or len(otp) != 6:
        raise HTTPException(
            status_code=400,
            detail="Enter a valid 6-digit OTP"
        )

    record = db.password_otps.find_one(
        {"email": email, "used": False},
        sort=[("created_at", DESCENDING), ("_id", DESCENDING)],
    )
    if not record:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")
    if int(record.get("verification_attempts", 0)) >= 5:
        db.password_otps.delete_one({"_id": record["_id"]})
        raise HTTPException(status_code=429, detail="Too many incorrect OTP attempts. Request a new code.")
    if not hmac.compare_digest(str(record.get("otp_hash", "")), otp_digest(email, otp)):
        db.password_otps.update_one({"_id": record["_id"]}, {"$inc": {"verification_attempts": 1}})
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    expires_at = as_utc_datetime(record.get("expires_at"))
    if expires_at is None or expires_at < now():

        db.password_otps.delete_one({
            "_id": record["_id"]
        })

        raise HTTPException(
            status_code=400,
            detail="OTP has expired"
        )

    if not db.users.find_one({
        "email": email
    }):
        raise HTTPException(
            status_code=400,
            detail="Invalid or expired OTP"
        )

    return {
        "ok": True,
        "message": "OTP verified successfully."
    }


# =========================================================
# RESET PASSWORD
# =========================================================

class ResetPasswordIn(BaseModel):
    email: EmailStr
    otp: str
    password: str


@app.post("/api/auth/reset-password")
def reset_password(x: ResetPasswordIn):
    email = str(x.email).strip().lower()
    otp = str(x.otp).strip()
    new_password = str(x.password)
    current_time = now()

    if not otp.isdigit() or len(otp) != 6:
        raise HTTPException(400, "Invalid OTP")
    if len(new_password) < 8 or len(new_password) > 72:
        raise HTTPException(400, "Password must be between 8 and 72 characters")

    record = db.password_otps.find_one(
        {"email": email, "used": False},
        sort=[("created_at", DESCENDING), ("_id", DESCENDING)],
    )
    if not record:
        raise HTTPException(400, "Invalid or expired OTP")

    expires_at = as_utc_datetime(record.get("expires_at"))
    if expires_at is None or expires_at < current_time:
        db.password_otps.delete_one({"_id": record["_id"]})
        raise HTTPException(400, "Invalid or expired OTP")

    attempt = increment_otp_attempt(
        db.password_otps, record["_id"], current_time, "verification_attempts"
    )
    if not attempt:
        raise HTTPException(429, "Too many incorrect OTP attempts. Request a new code.")

    expected_digest = otp_digest(email, otp)
    if not hmac.compare_digest(str(attempt.get("otp_hash", "")), expected_digest):
        raise HTTPException(400, "Invalid or expired OTP")

    user = db.users.find_one({"email": email})
    if not user:
        raise HTTPException(400, "Invalid or expired OTP")

    consumed = consume_otp(db.password_otps, record["_id"], current_time, expected_digest)
    if not consumed:
        raise HTTPException(400, "OTP already used or expired")

    # Revoke sessions before changing the password. If revocation fails, the
    # password remains unchanged and the caller can request a fresh OTP.
    revoke_user_sessions(db.sessions, str(user["_id"]), current_time, "password_reset")

    result = db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"password_hash": pwd.hash(new_password)}},
    )
    if result.matched_count != 1:
        raise HTTPException(400, "Account not found")

    refreshed_user = db.users.find_one({"_id": user["_id"]})
    try:
        notify_account_change(
            refreshed_user,
            "Password changed successfully",
            "Your Amma Home Foods password has been changed successfully.",
        )
    except Exception as exc:
        print("PASSWORD RESET NOTIFICATION ERROR:", type(exc).__name__)

    return {"ok": True, "message": "Password updated successfully."}

@app.get("/api/products")
def products(
    category: Optional[str] = None,
    q: Optional[str] = None,
    active: bool = True
):
    # Only the default public active catalogue is cacheable. Any request that
    # asks for inactive products bypasses Redis completely.
    cache_key = None
    if active:
        cache_key = "products:" + json.dumps({"category": (category or "").strip().lower(), "q": (q or "").strip().lower()}, sort_keys=True, separators=(",", ":"))
        cached = _public_catalog_cache_get(cache_key)
        if cached is not None:
            return cached
    query = {"is_active": True} if active else {}

    # Category matching is case-insensitive.
    if category:
        query["category"] = {
            "$regex": f"^{__import__('re').escape(category.strip())}$",
            "$options": "i"
        }

    if q:
        query["$or"] = [
            {"name": {"$regex": q, "$options": "i"}},
            {"description": {"$regex": q, "$options": "i"}},
            {"tags": {"$regex": q, "$options": "i"}}
        ]

    result = [
        clean_product_doc(x)
        for x in db.products.find(query).sort(
            [("featured", DESCENDING), ("name", ASCENDING)]
        )
    ]
    if cache_key is not None:
        _public_catalog_cache_set(cache_key, result)
    return result
@app.get("/api/products/home-showcase")
def home_showcase():
    key = "home-showcase"
    cached = _public_catalog_cache_get(key)
    if cached is not None:
        return cached
    result = [clean_product_doc(x) for x in db.products.find({"is_active":True,"show_home":True}).sort("gallery_order",ASCENDING)]
    _public_catalog_cache_set(key, result)
    return result
@app.get("/api/products/gallery")
def gallery():
    key = "gallery"
    cached = _public_catalog_cache_get(key)
    if cached is not None:
        return cached
    result = [clean_product_doc(x) for x in db.products.find({"is_active":True,"show_gallery":True}).sort("gallery_order",ASCENDING)]
    _public_catalog_cache_set(key, result)
    return result

@app.get("/api/products/new-arrivals")
def new_arrivals(limit: int = 8):
    """Return the most recently created active products for the Home screen."""
    bounded_limit = max(1, min(int(limit or 8), 24))
    cache_key = f"new-arrivals:{bounded_limit}"
    cached = _public_catalog_cache_get(cache_key)
    if cached is not None:
        return cached
    result = [
        clean_product_doc(item)
        for item in db.products.find({"is_active": True}).sort(
            [("created_at", DESCENDING), ("_id", DESCENDING)]
        ).limit(bounded_limit)
    ]
    _public_catalog_cache_set(cache_key, result)
    return result


def _read_home_content():
    saved = db.settings.find_one({"_id": "home_content"})
    payload = saved.get("content") if isinstance(saved, dict) else None
    if not isinstance(payload, dict):
        return normalize_home_content(DEFAULT_HOME_CONTENT)
    try:
        return normalize_home_content(payload)
    except ValueError:
        # A malformed legacy setting must not break the public Home screen.
        return normalize_home_content(DEFAULT_HOME_CONTENT)


@app.post("/api/admin/home-content/image")
async def upload_home_content_image(
    file: UploadFile = File(...),
    u=Depends(admin_user),
):
    """Upload a validated homepage banner image to permanent Cloudinary storage."""
    ext = Path(file.filename or "").suffix.lower()
    allowed_extensions = {".jpg", ".jpeg", ".png", ".webp"}
    if ext not in allowed_extensions:
        raise HTTPException(400, "Unsupported image format")

    max_upload_bytes = 5 * 1024 * 1024
    data = await file.read(max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "Uploaded image is empty")
    if len(data) > max_upload_bytes:
        raise HTTPException(413, "Image must be 5 MB or smaller")

    extension_by_format = {
        "JPEG": {".jpg", ".jpeg"},
        "PNG": {".png"},
        "WEBP": {".webp"},
    }
    try:
        with Image.open(io.BytesIO(data)) as uploaded_image:
            actual_format = str(uploaded_image.format or "").upper()
            width, height = uploaded_image.size
            if actual_format not in extension_by_format or ext not in extension_by_format[actual_format]:
                raise HTTPException(400, "Image content does not match its file extension")
            if width < 1 or height < 1 or width > 8000 or height > 8000 or width * height > 25_000_000:
                raise HTTPException(400, "Image dimensions are too large")
            uploaded_image.verify()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "Uploaded file is not a valid supported image")

    if not all(os.getenv(key, "").strip() for key in (
        "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"
    )):
        raise HTTPException(503, "Permanent image storage is not configured. Configure Cloudinary in the deployment environment.")

    try:
        result = cloudinary.uploader.upload(
            io.BytesIO(data),
            folder="amma-home-foods/home-banners",
            public_id=secrets.token_hex(16),
            resource_type="image",
            overwrite=False,
        )
        url = str(result.get("secure_url") or "").strip()
        if not url.startswith("https://"):
            raise RuntimeError("Cloudinary did not return a secure image URL")
    except Exception as exc:
        print("CLOUDINARY HOME BANNER UPLOAD ERROR:", type(exc).__name__)
        raise HTTPException(502, "Banner image upload failed. Please try again.")

    return {"ok": True, "url": url}


@app.get("/api/home-content")
def get_home_content():
    return _read_home_content()


@app.get("/api/admin/home-content")
def get_admin_home_content(u=Depends(admin_user)):
    return _read_home_content()


@app.put("/api/admin/home-content")
def update_admin_home_content(payload: dict = Body(...), u=Depends(admin_user)):
    try:
        content = normalize_home_content(payload)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    db.settings.update_one(
        {"_id": "home_content"},
        {"$set": {"content": content, "updated_at": now(), "updated_by": u["_id"]}},
        upsert=True,
    )
    return content


@app.get("/api/products/{pid}")
def product(pid:str):
    x = find_product_by_reference(pid, active_only=False)
    if not x: raise HTTPException(404,"Product not found")
    return clean_product_doc(x)

@app.put("/api/admin/products/bulk-offers")
def bulk_update_product_offers(x: BulkOfferIn, u=Depends(admin_user)):
    updated = 0
    for row in x.products:
        try:
            oid = __import__("bson").ObjectId(row.product_id)
        except Exception:
            continue
        product = db.products.find_one({"_id": oid})
        if not product:
            continue
        submitted = {str(v.get("weight")): v for v in row.variants if v.get("weight")}
        existing_by_weight = {str(v.get("weight")): v for v in product.get("variants", []) if v.get("weight")}
        # The legacy `prices` list is the canonical catalogue price list in this
        # project. Merge it into variants so every listed pack size is orderable.
        catalogue_prices = product.get("prices") or []
        if isinstance(catalogue_prices, dict):
            catalogue_prices = [{"weight": k, "price": v} for k, v in catalogue_prices.items()]
        source_rows = catalogue_prices if isinstance(catalogue_prices, list) and catalogue_prices else product.get("variants", [])
        variants = []
        seen = set()
        for source in source_rows:
            weight = str(source.get("weight") or "").strip()
            if not weight or weight in seen:
                continue
            seen.add(weight)
            old_variant = existing_by_weight.get(weight, {})
            change = submitted.get(weight, {})
            item = dict(old_variant)
            item["weight"] = weight
            try:
                item["price"] = float(source.get("price", old_variant.get("price", 0)) or 0)
            except (TypeError, ValueError):
                item["price"] = float(old_variant.get("price", 0) or 0)
            try:
                regular = float(change.get("regular_price", old_variant.get("regular_price", 0)) or 0)
            except (TypeError, ValueError):
                regular = 0.0
            item["regular_price"] = max(0.0, regular)
            variants.append(item)
        result = db.products.update_one({"_id": oid}, {"$set": {
            "variants": variants,
            "offer_active": bool(row.offer_active),
            "offer_start_at": row.offer_start_at,
            "offer_end_at": row.offer_end_at,
            "offer_label": (row.offer_label or "Festival Offer").strip()[:80],
            "updated_at": now(),
        }})
        if result.matched_count:
            updated += 1
    if updated:
        _public_catalog_cache_invalidate()
    return {"ok": True, "updated": updated}


@app.post("/api/admin/products")
def create_product(x:ProductIn, u=Depends(admin_user)):
    d=x.model_dump()
    d["images"] = normalize_product_images(d.get("images") or d.get("image"), BACKEND_URL)
    d["image"] = d["images"][0] if d["images"] else None
    d["created_at"]=now(); d["updated_at"]=now()
    r=db.products.insert_one(d); d["_id"]=r.inserted_id
    _public_catalog_cache_invalidate()
    return clean_product_doc(d)
@app.put("/api/admin/products/{pid}")
def update_product(pid:str,x:ProductIn,u=Depends(admin_user)):
    d=x.model_dump()
    d["images"] = normalize_product_images(d.get("images") or d.get("image"), BACKEND_URL)
    d["image"] = d["images"][0] if d["images"] else None
    d["updated_at"]=now()
    r=db.products.update_one({"_id":__import__("bson").ObjectId(pid)},{"$set":d})
    if not r.matched_count: raise HTTPException(404,"Product not found")
    _public_catalog_cache_invalidate()
    return {"ok":True}
@app.patch("/api/admin/products/{pid}/status")
def product_status(pid:str,is_active:bool,u=Depends(admin_user)):
    db.products.update_one({"_id":__import__("bson").ObjectId(pid)},{"$set":{"is_active":is_active,"updated_at":now()}})
    _public_catalog_cache_invalidate()
    return {"ok":True}
@app.post("/api/admin/products/{pid}/image")
async def product_image(
    pid: str,
    file: UploadFile = File(...),
    replace: bool = False,
    u=Depends(admin_user),
):
    try:
        product_id = __import__("bson").ObjectId(pid)
    except Exception:
        raise HTTPException(400, "Invalid product ID")

    product = db.products.find_one({"_id": product_id})

    if not product:
        raise HTTPException(404, "Product not found")

    ext = Path(file.filename or "").suffix.lower()
    allowed_extensions = {".jpg", ".jpeg", ".png", ".webp"}
    if ext not in allowed_extensions:
        raise HTTPException(400, "Unsupported image format")

    # Bound memory use before decoding, and validate the actual file signature
    # and image structure instead of trusting the filename or Content-Type.
    max_upload_bytes = 5 * 1024 * 1024
    data = await file.read(max_upload_bytes + 1)
    if not data:
        raise HTTPException(400, "Uploaded image is empty")
    if len(data) > max_upload_bytes:
        raise HTTPException(413, "Image must be 5 MB or smaller")

    extension_by_format = {
        "JPEG": {".jpg", ".jpeg"},
        "PNG": {".png"},
        "WEBP": {".webp"},
    }
    try:
        with Image.open(io.BytesIO(data)) as uploaded_image:
            actual_format = str(uploaded_image.format or "").upper()
            width, height = uploaded_image.size
            if actual_format not in extension_by_format or ext not in extension_by_format[actual_format]:
                raise HTTPException(400, "Image content does not match its file extension")
            if width < 1 or height < 1 or width > 8000 or height > 8000 or width * height > 25_000_000:
                raise HTTPException(400, "Image dimensions are too large")
            uploaded_image.verify()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "Uploaded file is not a valid supported image")

    # Store product images permanently in Cloudinary.
    # Hosting-platform local filesystems are not reliable as permanent storage.
    cloud_name = os.getenv("CLOUDINARY_CLOUD_NAME","").strip()
    cloud_api_key = os.getenv("CLOUDINARY_API_KEY","").strip()
    cloud_api_secret = os.getenv("CLOUDINARY_API_SECRET","").strip()

    if not cloud_name or not cloud_api_key or not cloud_api_secret:
        raise HTTPException(
            503,
            "Permanent image storage is not configured. Add CLOUDINARY_CLOUD_NAME, "
            "CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the deployment environment."
        )

    try:
        upload_result = cloudinary.uploader.upload(
            io.BytesIO(data),
            folder="amma-home-foods/products",
            public_id=secrets.token_hex(16),
            resource_type="image",
            overwrite=False,
        )
        url = str(upload_result.get("secure_url") or "").strip()
        if not url:
            raise RuntimeError("Cloudinary did not return a secure image URL")
    except Exception as e:
        print("CLOUDINARY PRODUCT IMAGE UPLOAD ERROR:", str(e))
        raise HTTPException(502, "Product image upload failed. Please try again.")

    if replace:
        # New image becomes the primary image.
        # Keep both fields for compatibility
        # with old and new storefront data.
        db.products.update_one(
            {"_id": product_id},
            {
                "$set": {
                    "images": [url],
                    "image": url,
                    "updated_at": now(),
                }
            },
        )
    else:
        # New product/additional image.
        db.products.update_one(
            {"_id": product_id},
            {
                "$push": {
                    "images": url
                },
                "$set": {
                    "image": url,
                    "updated_at": now(),
                },
            },
        )
    _public_catalog_cache_invalidate()

    return {
        "ok": True,
        "url": url,
    }
def delete_product(pid: str, u=Depends(admin_user)):
    result = db.products.delete_one({"_id": __import__("bson").ObjectId(pid)})
    if result.deleted_count:
        _public_catalog_cache_invalidate()
    return {"ok": True}
# ---------- ADDRESSES ----------
def _customer_address_owner_ids(u):
    # Support records created by older website/app versions that stored the
    # verified account email or stringified Mongo ID in user_id.
    values = [u["_id"], str(u["_id"])]
    email = str(u.get("email") or "").strip().lower()
    if email:
        values.append(email)
    return list(dict.fromkeys(values))


def _customer_address_owner_query(u):
    # Legacy email values may have mixed casing. Match only the authenticated
    # account's exact email (escaped and case-insensitive), never phone/name.
    conditions = [{"user_id": {"$in": _customer_address_owner_ids(u)}}]
    email = str(u.get("email") or "").strip()
    if email:
        conditions.append({
            "user_id": {
                "$regex": "^" + re.escape(email) + "$",
                "$options": "i",
            }
        })
    return {"$or": conditions}


@app.get("/api/addresses")
def addresses(u=Depends(auth)):
    return [
        clean_doc(x)
        for x in db.addresses.find(_customer_address_owner_query(u)).sort("created_at", DESCENDING)
    ]


@app.post("/api/addresses")
def add_address(x: Address, u=Depends(auth)):
    d = x.model_dump()
    d["user_id"] = u["_id"]
    d["created_at"] = now()
    owner_query = _customer_address_owner_query(u)
    if d.get("is_default"):
        db.addresses.update_many(owner_query, {"$set": {"is_default": False}})
    r = db.addresses.insert_one(d)
    d["_id"] = r.inserted_id
    try:
        notify_account_change(u, "Address saved successfully", "A new delivery address was added to your Amma Home Foods account.")
    except Exception as exc:
        print("ADDRESS ADD NOTIFICATION ERROR:", str(exc))
    return clean_doc(d)


@app.put("/api/addresses/{aid}")
def edit_address(aid: str, x: Address, u=Depends(auth)):
    try:
        address_id = __import__("bson").ObjectId(aid)
    except Exception:
        raise HTTPException(400, "Invalid address ID")

    owner_query = _customer_address_owner_query(u)
    owned_address = {"_id": address_id, **owner_query}
    existing = db.addresses.find_one(owned_address)
    if not existing:
        raise HTTPException(404, "Address not found")

    changes = x.model_dump(exclude_unset=True)
    if changes.get("is_default") is True:
        db.addresses.update_many(
            {"$and": [owner_query, {"_id": {"$ne": address_id}}]},
            {"$set": {"is_default": False}},
        )
    db.addresses.update_one(
        owned_address,
        {"$set": {**changes, "updated_at": now()}},
    )
    updated = db.addresses.find_one(owned_address)

    try:
        notify_account_change(
            u,
            "Address updated successfully",
            "Your saved delivery address was updated successfully.",
        )
    except Exception as exc:
        print("ADDRESS UPDATE NOTIFICATION ERROR:", str(exc))

    return clean_doc(updated)


@app.delete("/api/addresses/{aid}")
def del_address(aid: str, u=Depends(auth)):
    try:
        address_id = __import__("bson").ObjectId(aid)
    except Exception:
        raise HTTPException(400, "Invalid address ID")
    result = db.addresses.delete_one({
        "_id": address_id,
        **_customer_address_owner_query(u),
    })
    if result.deleted_count == 0:
        raise HTTPException(404, "Address not found")
    try:
        notify_account_change(u, "Address removed", "A saved delivery address was removed from your account.")
    except Exception as exc:
        print("ADDRESS DELETE NOTIFICATION ERROR:", str(exc))
    return {"ok": True}

# =========================================================
# EMAIL / PDF / WHATSAPP
# =========================================================

BRAND_LOGO_URL = "https://ammahomepickles.in/logo.jpg"
WHATSAPP_LOGO_PATH = os.getenv(
    "WHATSAPP_LOGO_PATH",
    str(Path(__file__).resolve().parent / "logo.jpg"),
)
BRAND_ADDRESS = "Bellampalli, Mancherial Dist, Telangana - 500001"
BRAND_PHONES = "6300787801 | 9010420155"
BRAND_EMAIL = "ammahomefoods02@gmail.com"

def _fetch_brand_logo():
    """Fetch the public website logo for ReportLab PDF generation."""
    # Prefer a local logo when it exists so PDF generation does not depend
    # on an external HTTP request.
    local_candidates = [
        Path(__file__).resolve().parent / "logo.jpg",
        Path(__file__).resolve().parent / "logo.png",
        UPLOAD_DIR / "logo.jpg",
        UPLOAD_DIR / "logo.png",
    ]

    for path in local_candidates:
        try:
            if path.exists() and path.is_file():
                return ImageReader(str(path))
        except Exception as exc:
            print("LOCAL PDF LOGO ERROR:", str(exc))

    try:
        r = requests.get(BRAND_LOGO_URL, timeout=10)
        r.raise_for_status()
        # ReportLab accepts ImageReader around an in-memory stream.
        return ImageReader(io.BytesIO(r.content))
    except Exception as e:
        print("BRAND LOGO FETCH ERROR:", str(e))
        return None

def invoice_pdf(order):
    """
    Professional invoice PDF.

    Timestamps:
    - Order placed = created_at
    - Razorpay payment verified = payment_verified_at
    - COD payment collected = cod_collected_at
    - All customer-facing timestamps are displayed in IST.
    """

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)

    w, h = A4

    # =====================================================
    # HEADER
    # =====================================================

    c.setFillColorRGB(0.08, 0.25, 0.17)
    c.roundRect(
        35,
        h - 135,
        w - 70,
        95,
        10,
        fill=1,
        stroke=0,
    )

    logo = _fetch_brand_logo()
    if logo:
        try:
            c.drawImage(logo, 50, h - 120, width=68, height=68, preserveAspectRatio=True, mask='auto')
        except Exception as e:
            print("PDF LOGO DRAW ERROR:", str(e))

    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(128, h - 70, "AMMA HOME FOODS")
    c.setFont("Helvetica", 8.5)
    c.drawString(128, h - 86, "Authentic Taste. Pure Love.")
    c.drawString(128, h - 101, BRAND_ADDRESS)
    c.drawString(128, h - 114, f"Phone: {BRAND_PHONES}  |  Email: {BRAND_EMAIL}")

    y = h - 160

    # =====================================================
    # TITLE
    # =====================================================

    c.setFillColorRGB(0.08, 0.15, 0.11)

    c.setFont(
        "Helvetica-Bold",
        18,
    )

    c.drawString(
        50,
        y,
        "Order Invoice",
    )

    y -= 32

    # =====================================================
    # ORDER INFORMATION
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Order placed",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        145,
        y,
        now_ist_text(order.get("created_at")),
    )

    y -= 18

    # -----------------------------------------------------
    # PAYMENT VERIFIED
    # -----------------------------------------------------

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Payment verified",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    payment_method = str(
        order.get(
            "payment_method",
            "",
        )
    ).lower()

    payment_status = str(
        order.get(
            "payment_status",
            "",
        )
    ).lower()

    payment_verified_at = (
        order.get("payment_verified_at")
        or order.get("cod_collected_at")
    )

    if payment_verified_at:

        payment_text = now_ist_text(
            payment_verified_at
        )

    elif payment_method == "cod":

        payment_text = (
            "Pending — Cash on Delivery"
        )

    elif payment_status in (
        "payment_pending",
        "pending",
        "",
    ):

        payment_text = (
            "Pending — Online payment"
        )

    else:

        payment_text = (
            payment_status
            .replace("_", " ")
            .title()
        )

    c.drawString(
        145,
        y,
        payment_text,
    )

    y -= 18

    # -----------------------------------------------------
    # ORDER ID
    # -----------------------------------------------------

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Order ID",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        145,
        y,
        str(
            order.get(
                "order_number",
                "",
            )
        ),
    )

    y -= 18

    # -----------------------------------------------------
    # CUSTOMER
    # -----------------------------------------------------

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Customer",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        145,
        y,
        str(
            order.get(
                "customer_name",
                "",
            )
        ),
    )

    y -= 18

    # -----------------------------------------------------
    # PHONE
    # -----------------------------------------------------

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Phone",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        145,
        y,
        str(
            order.get(
                "phone",
                "",
            )
        ),
    )

    y -= 18

    # -----------------------------------------------------
    # PAYMENT METHOD
    # -----------------------------------------------------

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Payment",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        145,
        y,
        str(
            order.get(
                "payment_method",
                "",
            )
        ).upper(),
    )

    y -= 35

    # =====================================================
    # DELIVERY ADDRESS
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        12,
    )

    c.drawString(
        50,
        y,
        "Delivery Address",
    )

    y -= 18

    shipping = order.get(
        "shipping",
        {},
    )

    if not isinstance(
        shipping,
        dict,
    ):
        shipping = {}

    address_lines = [
        shipping.get("name", ""),
        shipping.get("phone", ""),
        shipping.get("address", ""),
        shipping.get("city", ""),
        shipping.get("state", ""),
        shipping.get("pincode", ""),
    ]

    c.setFont(
        "Helvetica",
        9,
    )

    for line in address_lines:

        if line:

            c.drawString(
                50,
                y,
                str(line)[:100],
            )

            y -= 14

    y -= 15

    # =====================================================
    # ITEMS
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        11,
    )

    c.drawString(
        50,
        y,
        "Item",
    )

    c.drawString(
        330,
        y,
        "Qty",
    )

    c.drawString(
        390,
        y,
        "Price",
    )

    c.drawString(
        470,
        y,
        "Total",
    )

    y -= 8

    c.line(
        50,
        y,
        w - 50,
        y,
    )

    y -= 20

    c.setFont(
        "Helvetica",
        9,
    )

    for item in order.get(
        "items",
        [],
    ):

        name = str(
            item.get(
                "name",
                "",
            )
        )

        weight = str(
            item.get(
                "weight",
                "",
            )
        )

        try:
            qty = int(
                item.get(
                    "quantity",
                    1,
                )
            )
        except Exception:
            qty = 1

        try:
            price = float(
                item.get(
                    "price",
                    0,
                )
            )
        except Exception:
            price = 0.0

        total = price * qty

        display_name = (
            f"{name} ({weight})"
            if weight
            else name
        )

        c.drawString(
            50,
            y,
            display_name[:45],
        )

        c.drawString(
            330,
            y,
            str(qty),
        )

        c.drawString(
            390,
            y,
            f"Rs.{price:,.2f}",
        )

        c.drawString(
            470,
            y,
            f"Rs.{total:,.2f}",
        )

        y -= 18

    y -= 10

    # =====================================================
    # TOTAL
    # =====================================================

    box_height = 85

    c.setFillColorRGB(
        0.95,
        0.97,
        0.95,
    )

    c.roundRect(
        45,
        y - box_height,
        w - 90,
        box_height,
        10,
        fill=1,
        stroke=0,
    )

    c.setFillColorRGB(
        0.08,
        0.25,
        0.17,
    )

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        65,
        y - 25,
        "Subtotal",
    )

    c.drawRightString(
        w - 65,
        y - 25,
        f"Rs.{float(order.get('subtotal', 0)):,.2f}",
    )

    c.drawString(
        65,
        y - 45,
        "Delivery",
    )

    c.drawRightString(
        w - 65,
        y - 45,
        f"Rs.{float(order.get('delivery_charge', 0)):,.2f}",
    )

    c.setFont(
        "Helvetica-Bold",
        15,
    )

    c.drawString(
        65,
        y - 68,
        "Grand Total",
    )

    c.drawRightString(
        w - 65,
        y - 68,
        f"Rs.{float(order.get('total', 0)):,.2f}",
    )

    # =====================================================
    # FOOTER
    # =====================================================

    y -= 120

    c.setFillColorRGB(
        0.35,
        0.40,
        0.37,
    )

    c.setFont(
        "Helvetica",
        9,
    )

    c.drawString(
        50,
        y,
        "GST: Not applicable | FSSAI: Not applicable",
    )

    c.drawString(
        50,
        y - 16,
        "This is a simple order receipt for homemade food products.",
    )

    c.setFillColorRGB(
        0.08,
        0.25,
        0.17,
    )

    c.setFont(
        "Helvetica-Bold",
        11,
    )

    c.drawCentredString(
        w / 2,
        y - 50,
        "Thank you for ordering from Amma Home Foods!",
    )

    c.save()

    buf.seek(0)

    return buf.getvalue()

# =========================================================
# ORDER ID PDF
# =========================================================

def order_id_pdf(order):

    buf = io.BytesIO()

    c = canvas.Canvas(
        buf,
        pagesize=A4,
    )

    w, h = A4

    # =====================================================
    # HEADER
    # =====================================================

    c.setFillColorRGB(0.08, 0.25, 0.17)
    c.roundRect(30, h - 135, w - 60, 95, 12, fill=1, stroke=0)

    logo = _fetch_brand_logo()
    if logo:
        try:
            c.drawImage(logo, 48, h - 120, width=68, height=68, preserveAspectRatio=True, mask='auto')
        except Exception as e:
            print("PDF LOGO DRAW ERROR:", str(e))

    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 21)
    c.drawString(126, h - 67, "AMMA HOME FOODS")
    c.setFont("Helvetica", 8.5)
    c.drawString(126, h - 83, "Authentic Taste. Pure Love.")
    c.drawString(126, h - 98, BRAND_ADDRESS)
    c.drawString(126, h - 111, f"Phone: {BRAND_PHONES}  |  Email: {BRAND_EMAIL}")

    y = h - 160

    # =====================================================
    # TITLE
    # =====================================================

    c.setFillColorRGB(
        0.08,
        0.15,
        0.11,
    )

    c.setFont(
        "Helvetica-Bold",
        18,
    )

    c.drawString(
        50,
        y,
        "Order Confirmation",
    )

    y -= 32

    # =====================================================
    # ORDER PLACED
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Order placed",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        160,
        y,
        now_ist_text(
            order.get("created_at")
        ),
    )

    y -= 20

    # =====================================================
    # PAYMENT VERIFIED
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Payment verified",
    )

    payment_method = str(
        order.get(
            "payment_method",
            "",
        )
    ).lower()

    payment_verified_at = (
        order.get("payment_verified_at")
        or order.get("cod_collected_at")
    )

    c.setFont(
        "Helvetica",
        10,
    )

    if payment_verified_at:

        payment_text = now_ist_text(
            payment_verified_at
        )

    elif payment_method == "cod":

        payment_text = (
            "Pending — Cash on Delivery"
        )

    else:

        payment_text = (
            "Pending — Online payment"
        )

    c.drawString(
        160,
        y,
        payment_text,
    )

    y -= 22

    # =====================================================
    # ORDER ID
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Order ID",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    c.drawString(
        160,
        y,
        str(
            order.get(
                "order_number",
                "",
            )
        ),
    )

    y -= 22

    # =====================================================
    # STATUS
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        10,
    )

    c.drawString(
        50,
        y,
        "Order status",
    )

    c.setFont(
        "Helvetica",
        10,
    )

    status = str(
        order.get(
            "status",
            "pending",
        )
    ).replace(
        "_",
        " ",
    ).title()

    c.drawString(
        160,
        y,
        status,
    )

    y -= 35

    # =====================================================
    # CUSTOMER
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        12,
    )

    c.drawString(
        50,
        y,
        "Customer",
    )

    y -= 18

    c.setFont(
        "Helvetica",
        10,
    )

    customer_lines = [
        order.get(
            "customer_name",
            "",
        ),
        order.get(
            "email",
            "",
        ),
        order.get(
            "phone",
            "",
        ),
    ]

    for line in customer_lines:

        if line:

            c.drawString(
                50,
                y,
                str(line)[:100],
            )

            y -= 15

    y -= 12

    # =====================================================
    # ITEMS
    # =====================================================

    c.setFont(
        "Helvetica-Bold",
        12,
    )

    c.drawString(
        50,
        y,
        "Items",
    )

    y -= 22

    c.setFont(
        "Helvetica",
        10,
    )

    for item in order.get(
        "items",
        [],
    ):

        name = str(
            item.get(
                "name",
                "",
            )
        )

        weight = str(
            item.get(
                "weight",
                "",
            )
        )

        try:

            qty = int(
                item.get(
                    "quantity",
                    1,
                )
            )

        except Exception:

            qty = 1

        try:

            amount = (
                float(
                    item.get(
                        "price",
                        0,
                    )
                )
                * qty
            )

        except Exception:

            amount = 0.0

        display_name = (
            f"{name} ({weight})"
            if weight
            else name
        )

        c.drawString(
            50,
            y,
            display_name[:55],
        )

        c.drawRightString(
            w - 60,
            y,
            f"x {qty}   Rs.{amount:,.2f}",
        )

        y -= 19

    y -= 15

    # =====================================================
    # TOTAL BOX
    # =====================================================

    c.setFillColorRGB(
        0.95,
        0.97,
        0.95,
    )

    c.roundRect(
        45,
        y - 75,
        w - 90,
        75,
        10,
        fill=1,
        stroke=0,
    )

    c.setFillColorRGB(
        0.10,
        0.25,
        0.17,
    )

    c.setFont(
        "Helvetica-Bold",
        11,
    )

    c.drawString(
        65,
        y - 25,
        "Payment Method",
    )

    c.drawRightString(
        w - 65,
        y - 25,
        str(
            order.get(
                "payment_method",
                "",
            )
        ).upper(),
    )

    c.drawString(
        65,
        y - 47,
        "Total",
    )

    c.setFont(
        "Helvetica-Bold",
        16,
    )

    c.drawRightString(
        w - 65,
        y - 47,
        f"Rs.{float(order.get('total', 0)):,.2f}",
    )

    # =====================================================
    # FOOTER
    # =====================================================

    y -= 115

    c.setFillColorRGB(
        0.35,
        0.40,
        0.37,
    )

    c.setFont(
        "Helvetica",
        9,
    )

    c.drawString(
        50,
        y,
        "Thank you for choosing Amma Home Foods.",
    )

    c.drawString(50, y - 16, "Pure Homemade Taste • Freshly Prepared • Hygienic Packing")
    c.drawString(50, y - 32, BRAND_ADDRESS)
    c.drawString(50, y - 48, f"Phone: {BRAND_PHONES}  |  Email: {BRAND_EMAIL}")

    c.save()

    buf.seek(0)

    return buf.getvalue()

# =========================================================
# EMAIL
# =========================================================

def send_email(order, kind="order_confirmation"):
    key = os.getenv("RESEND_API_KEY")
    recipient = order.get("email", "")

    if not recipient:
        return {
            "sent": False,
            "reason": "no_recipient"
        }

    if not key:
        db.email_logs.insert_one({
            "order_id": order["_id"],
            "recipient": recipient,
            "kind": kind,
            "sent": False,
            "error": "RESEND_API_KEY not configured",
            "created_at": now(),
        })

        return {
            "sent": False,
            "reason": "email_not_configured"
        }

    # ---------------------------------------------
    # GENERATE BOTH PDF ATTACHMENTS
    # ---------------------------------------------

    order_id_pdf_data = order_id_pdf(order)
    invoice_pdf_data = invoice_pdf(order)

    order_number = order["order_number"]

    customer_name = (
        order.get("customer_name")
        or order.get("shipping", {}).get("name")
        or "Customer"
    )

    payment_method = str(
        order.get("payment_method", "")
    ).upper()

    payment_status = str(
        order.get("payment_status", "")
    ).upper()

    status = str(
        order.get("status", "confirmed")
    ).replace("_", " ").title()

    total = float(order.get("total", 0))

    shipping = order.get("shipping", {})

    address = shipping.get("address", "")
    city = shipping.get("city", "")
    state = shipping.get("state", "")
    pincode = shipping.get("pincode", "")

    address_text = ", ".join(
        x for x in [
            address,
            city,
            state,
            pincode,
        ]
        if x
    )

    # ---------------------------------------------
    # ITEM HTML
    # ---------------------------------------------

    item_rows = ""

    for item in order.get("items", []):
        item_total = (
            float(item.get("price", 0))
            * int(item.get("quantity", 0))
        )

        item_rows += f"""
        <tr>
            <td style="
                padding:14px 0;
                border-bottom:1px solid #edf1ed;
            ">
                <div style="
                    font-weight:700;
                    color:#173628;
                    font-size:14px;
                ">
                    {item.get("name", "")}
                </div>

                <div style="
                    margin-top:4px;
                    color:#87938b;
                    font-size:12px;
                ">
                    {item.get("weight", "")}
                    × {item.get("quantity", 0)}
                </div>
            </td>

            <td align="right" style="
                padding:14px 0;
                border-bottom:1px solid #edf1ed;
                font-weight:700;
                color:#285d40;
                font-size:13px;
            ">
                ₹{item_total:,.2f}
            </td>
        </tr>
        """

    # ---------------------------------------------
    # PREMIUM EMAIL
    # ---------------------------------------------

    html = f"""
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport"
      content="width=device-width,initial-scale=1.0">
<title>Amma Home Foods Order</title>
</head>

<body style="
    margin:0;
    padding:0;
    background:#f1f3ee;
    font-family:Arial,Helvetica,sans-serif;
">

<table width="100%"
       cellpadding="0"
       cellspacing="0"
       style="background:#f1f3ee;padding:35px 12px;">

<tr>
<td align="center">

<table width="620"
       cellpadding="0"
       cellspacing="0"
       style="
           max-width:620px;
           width:100%;
           background:#ffffff;
           border-radius:18px;
           overflow:hidden;
           box-shadow:0 10px 35px rgba(20,50,35,.08);
       ">

<!-- HEADER -->

<tr>
<td style="background:#174c35;padding:22px 28px;">
<table width="100%" cellpadding="0" cellspacing="0">
<tr>
<td width="82" valign="middle">
<img src="https://ammahomepickles.in/logo.jpg" width="68" height="68" alt="Amma Home Foods" style="display:block;border:0;border-radius:50%;background:#ffffff;padding:4px;">
</td>
<td valign="middle" style="padding-left:12px;">
<div style="color:#ffffff;font-size:25px;font-weight:800;letter-spacing:.4px;">AMMA HOME FOODS</div>
<div style="margin-top:5px;color:#dbe9df;font-size:12px;">Authentic Taste. Pure Love.</div>
<div style="margin-top:8px;color:#ffffff;font-size:11px;line-height:1.55;">Bellampalli, Mancherial Dist, Telangana - 500001<br>Phone: 6300787801 | 9010420155<br>Email: ammahomefoods02@gmail.com</div>
</td>
</tr>
</table>
</td>
</tr>

<!-- BODY -->

<tr>
<td style="padding:35px 34px;">

<div style="
    display:inline-block;
    padding:7px 11px;
    border-radius:20px;
    background:#edf7ef;
    color:#287047;
    font-size:10px;
    font-weight:800;
    letter-spacing:1px;
">
ORDER CONFIRMED
</div>

<h1 style="
    margin:18px 0 10px;
    color:#173628;
    font-size:27px;
    line-height:1.25;
">
Thank you for ordering from
Amma Home Foods
</h1>

<p style="
    margin:0 0 25px;
    color:#738078;
    font-size:13px;
    line-height:1.7;
">
Hi {customer_name},<br>
Your order has been successfully placed and is now being
prepared with care.
</p>

<!-- ORDER ID -->

<table width="100%"
       cellpadding="0"
       cellspacing="0"
       style="
           background:#f7f9f6;
           border:1px solid #e1e9e2;
           border-radius:12px;
       ">

<tr>

<td style="padding:16px;">

<div style="
    color:#8a958f;
    font-size:9px;
    font-weight:700;
    letter-spacing:1.5px;
">
ORDER ID
</div>

<div style="
    margin-top:5px;
    color:#173628;
    font-size:16px;
    font-weight:800;
">
{order_number}
</div>

</td>

<td align="right"
    style="padding:16px;">

<div style="
    display:inline-block;
    padding:7px 11px;
    border-radius:20px;
    background:#e8f5eb;
    color:#258046;
    font-size:10px;
    font-weight:800;
">
{status}
</div>

</td>

</tr>

</table>

<!-- STORE -->

<table width="100%"
       cellpadding="0"
       cellspacing="0"
       style="margin-top:22px;">

<tr>

<td width="48"
    valign="top">

<div style="
    width:40px;
    height:40px;
    border-radius:10px;
    background:#eef5ef;
    text-align:center;
    line-height:40px;
    color:#2e6d4a;
    font-size:20px;
">
●
</div>

</td>

<td valign="top">

<div style="
    color:#173628;
    font-size:13px;
    font-weight:800;
">
AMMA HOME FOODS
</div>

<div style="
    margin-top:4px;
    color:#7b877f;
    font-size:11px;
    line-height:1.5;
">
Bellampalli, Mancherial Dist, Telangana
</div>

</td>

</tr>

</table>

<!-- ITEMS -->

<div style="
    margin-top:28px;
    color:#173628;
    font-size:14px;
    font-weight:800;
">
Order Summary
</div>

<table width="100%"
       cellpadding="0"
       cellspacing="0"
       style="margin-top:5px;">

{item_rows}

<tr>
<td style="
    padding-top:18px;
    color:#718078;
    font-size:12px;
">
Subtotal
</td>

<td align="right"
    style="
        padding-top:18px;
        color:#315541;
        font-size:12px;
        font-weight:700;
    ">
₹{float(order.get("subtotal",0)):,.2f}
</td>
</tr>

<tr>
<td style="
    padding-top:8px;
    color:#718078;
    font-size:12px;
">
Delivery
</td>

<td align="right"
    style="
        padding-top:8px;
        color:#315541;
        font-size:12px;
        font-weight:700;
    ">
₹{float(order.get("delivery_charge",0)):,.2f}
</td>
</tr>

<tr>
<td style="
    padding-top:13px;
    color:#173628;
    font-size:15px;
    font-weight:800;
">
Total
</td>

<td align="right"
    style="
        padding-top:13px;
        color:#1f7047;
        font-size:17px;
        font-weight:800;
    ">
₹{total:,.2f}
</td>
</tr>

</table>

<!-- PAYMENT -->

<table width="100%"
       cellpadding="0"
       cellspacing="0"
       style="
           margin-top:22px;
           background:#f8faf8;
           border-radius:12px;
       ">

<tr>

<td style="padding:14px;">

<div style="
    color:#89948e;
    font-size:9px;
    font-weight:700;
">
PAYMENT METHOD
</div>

<div style="
    margin-top:4px;
    color:#315541;
    font-size:12px;
    font-weight:800;
">
{payment_method}
</div>

</td>

<td align="right"
    style="padding:14px;">

<div style="
    color:#89948e;
    font-size:9px;
    font-weight:700;
">
PAYMENT STATUS
</div>

<div style="
    margin-top:4px;
    color:#287047;
    font-size:12px;
    font-weight:800;
">
{payment_status}
</div>

</td>

</tr>

</table>

<!-- ADDRESS -->

<div style="
    margin-top:22px;
    padding:15px;
    border:1px solid #e5ebe6;
    border-radius:12px;
">

<div style="
    color:#173628;
    font-size:11px;
    font-weight:800;
">
DELIVERY ADDRESS
</div>

<div style="
    margin-top:7px;
    color:#748079;
    font-size:11px;
    line-height:1.6;
">
{shipping.get("name", customer_name)}<br>
{address_text}
</div>

</div>

<!-- BUTTON -->

<div style="
    margin-top:27px;
    text-align:center;
">

<a href="{os.getenv("FRONTEND_URL","https://www.ammahomepickles.in")}/orders/{str(order["_id"])}"
   style="
       display:inline-block;
       padding:13px 23px;
       border-radius:9px;
       background:#286744;
       color:#ffffff;
       text-decoration:none;
       font-size:12px;
       font-weight:800;
   ">
View Order Details
</a>

</div>

<p style="
    margin:25px 0 0;
    color:#8b958f;
    font-size:10px;
    line-height:1.6;
    text-align:center;
">
Your invoice and order confirmation are attached to this email.
</p>

</td>
</tr>

<!-- FOOTER -->

<tr>
<td style="
    background:#174c35;
    padding:18px 30px;
    text-align:center;
">

<div style="
    color:#ffffff;
    font-size:11px;
    font-weight:700;
">
Pure Homemade Taste • Freshly Prepared • Hygienic Packing
</div>

<div style="margin-top:8px;color:#bdd2c4;font-size:9px;line-height:1.6;">
Bellampalli, Mancherial Dist, Telangana - 500001<br>6300787801 | 9010420155 | ammahomefoods02@gmail.com<br>© Amma Home Foods
</div>

</td>
</tr>

</table>

</td>
</tr>

</table>

</body>
</html>
"""


    if kind == "payment_confirmation":
        sender_purpose = "payments"
    elif str(kind).startswith("shipment_") or kind in {
        "order_packed",
        "order_shipped",
        "order_processing",
        "order_ready_to_ship",
        "order_in_transit",
        "order_out_for_delivery",
        "order_delivered",
        "order_returned",
    }:
        sender_purpose = "shipping"
    else:
        sender_purpose = "order_confirmation"

    email_subject_labels = {
        "order_confirmation": "Confirmed",
        "payment_confirmation": "Payment Confirmed",
        "order_packed": "Packed",
        "order_shipped": "Shipped",
        "order_processing": "Being Prepared",
        "order_ready_to_ship": "Ready to Ship",
        "order_in_transit": "In Transit",
        "order_out_for_delivery": "Out for Delivery",
        "order_delivered": "Delivered",
        "order_returned": "Returned",
    }
    email_subject_label = email_subject_labels.get(
        kind, str(kind).replace("_", " ").title()
    )

    payload = {
        "from": get_resend_sender(sender_purpose),
        "to": [recipient],


        "subject": (
            f"Your Amma Home Foods order {order_number} - {email_subject_label}"
        ),

        "html": html,

        "attachments": [
            {
                "filename": "Order_ID.pdf",
                "content": base64.b64encode(
                    order_id_pdf_data
                ).decode(),
            },
            {
                "filename": "Order_Invoice.pdf",
                "content": base64.b64encode(
                    invoice_pdf_data
                ).decode(),
            },
        ],
    }

    try:
        rr = requests.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=20,
        )

        ok = rr.ok
        err = None if ok else f"Resend HTTP {rr.status_code}"

    except Exception as e:
        ok = False
        err = f"Request failed: {type(e).__name__}"


    db.email_logs.insert_one({
        "order_id": order["_id"],
        "recipient": recipient,
        "kind": kind,
        "sent": ok,
        "error": err,
        "created_at": now(),
    })

    return {
        "sent": ok,
        "error": err,
    }

def send_whatsapp(order, text):
    """Backward-compatible wrapper used by existing order/status notifications."""
    phone = str(order.get("phone", "")).strip()
    if not phone:
        return False
    return send_evolution_text(phone, text)


def send_account_whatsapp(phone: str, text: str) -> bool:
    try:
        return send_evolution_text(phone, text)
    except Exception as exc:
        print("ACCOUNT WHATSAPP NOTIFICATION ERROR:", str(exc))
        return False


def send_notification_email(
    to_email: str,
    subject: str,
    title: str,
    body: str,
    purpose: str = "security",
) -> bool:
    """Branded notification email for account/contact events; no order PDFs."""
    if not to_email:
        return False
    key = os.getenv("RESEND_API_KEY", "").strip()
    if not key:
        print("ACCOUNT EMAIL NOTIFICATION: RESEND_API_KEY is not configured")
        return False
    html = f"""<!doctype html><html><body style="margin:0;background:#f1f3ee;font-family:Arial,Helvetica,sans-serif;"><div style="max-width:620px;margin:35px auto;padding:0 14px;"><div style="background:#174c35;color:#fff;border-radius:18px 18px 0 0;padding:24px 28px;"><div style="font-size:22px;font-weight:800;">AMMA HOME FOODS</div><div style="margin-top:5px;color:#dbe9df;font-size:12px;">Authentic Taste. Pure Love.</div></div><div style="background:#fff;padding:34px 30px;border:1px solid #e2e9e3;"><div style="display:inline-block;background:#edf7ef;color:#287047;border-radius:20px;padding:7px 11px;font-size:10px;font-weight:800;letter-spacing:1px;">ACCOUNT &amp; SECURITY</div><h2 style="color:#173628;font-size:26px;margin:18px 0 10px;">{title}</h2><p style="color:#66746c;font-size:14px;line-height:1.7;white-space:pre-line;">{body}</p></div><div style="background:#174c35;color:#bdd2c4;text-align:center;padding:18px;font-size:10px;line-height:1.6;border-radius:0 0 18px 18px;">Bellampalli, Mancherial Dist, Telangana - 500001<br>6300787801 | 9010420155 | ammahomefoods02@gmail.com<br>© Amma Home Foods</div></div></body></html>"""
    try:
        response = requests.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"}, json={"from": get_resend_sender(purpose), "to": [to_email], "subject": subject, "html": html}, timeout=20)
        if not response.ok:
            print(
                "ACCOUNT EMAIL NOTIFICATION ERROR:",
                {"status_code": response.status_code, "purpose": purpose},
            )
        return response.ok
    except Exception as exc:
        print(
            "ACCOUNT EMAIL NOTIFICATION ERROR:",
            {"error_type": type(exc).__name__, "purpose": purpose},
        )
        return False


def notify_account_change(user: dict, title: str, email_body: str) -> dict:
    name = str(user.get("name") or "Customer").strip()
    email = str(user.get("email") or "").strip()
    phone = str(user.get("phone") or "").strip()
    message = f"Hello {name},\n\n{email_body}\n\nIf you did not make this change, please contact Amma Home Foods immediately."
    title_lower = title.lower()
    sender_purpose = "accounts" if title_lower.startswith("welcome") else "security"
    email_sent = (
        send_notification_email(
            email,
            f"Amma Home Foods — {title}",
            title,
            message,
            purpose=sender_purpose,
        )
        if email
        else False
    )
    whatsapp_sent = send_account_whatsapp(phone, f"AMMA HOME FOODS\n\n{title}\n\n{message}") if phone else False
    sms_sent = send_textbee_sms(phone, f"Amma Home Foods: {title}. If this wasn't you, contact ammahomefoods02@gmail.com.") if phone else False
    return {"email_sent": email_sent, "whatsapp_sent": whatsapp_sent, "sms_sent": sms_sent}

# ---------- ORDERS ----------
STATUS = [
    "pending",
    "payment_pending",
    "confirmed",
    "processing",
    "packed",
    "ready_to_ship",
    "shipped",
    "in_transit",
    "out_for_delivery",
    "delivered",
    "cancelled",
    "payment_failed",
    "returned",
]
def order_number(): return generate_order_number()
def expire_abandoned_razorpay_orders():
    """
    Expire genuinely abandoned Razorpay checkouts only after checking the
    provider. A captured payment must always win over the local timeout.
    Provider/API errors and still-active payment attempts remain pending so
    the next scheduler pass can safely retry reconciliation.
    """
    cutoff = now() - timedelta(minutes=30)
    expired = list(
        db.orders.find(
            {
                "payment_method": "razorpay",
                "payment_status": "payment_pending",
                "status": "payment_pending",
                "payment_created_at": {"$lt": cutoff},
            }
        )
    )

    expired_count = 0
    for order in expired:
        try:
            rz = razorpay.Client(auth=(
                os.getenv("RAZORPAY_KEY_ID", ""),
                os.getenv("RAZORPAY_KEY_SECRET", ""),
            ))
            payment_list = rz.order.payments(order.get("razorpay_order_id"))
            payments = payment_list.get("items", []) if isinstance(payment_list, dict) else []
        except Exception as exc:
            print("RAZORPAY TIMEOUT RECONCILIATION ERROR:", type(exc).__name__)
            # Never convert an order to failed when provider state is unknown.
            continue

        expected_amount = rupees_to_paise(order.get("total", 0))
        captured = next((
            payment for payment in payments
            if payment.get("status") == "captured"
            and payment.get("order_id") == order.get("razorpay_order_id")
            and int(payment.get("amount", 0) or 0) == expected_amount
        ), None)

        if captured:
            paid_at = now()
            result = db.orders.update_one(
                {
                    "_id": order["_id"],
                    "payment_method": "razorpay",
                    "razorpay_order_id": order.get("razorpay_order_id"),
                    "payment_status": "payment_pending",
                    "status": "payment_pending",
                },
                {
                    "$set": {
                        "payment_status": "paid",
                        "payment_id": captured.get("id"),
                        "payment_verified_at": paid_at,
                        "status": "confirmed",
                        "updated_at": paid_at,
                    },
                    "$push": {
                        "status_history": {
                            "status": "confirmed",
                            "at": paid_at,
                            "source": "razorpay_timeout_reconciliation",
                        }
                    },
                },
            )
            latest = db.orders.find_one({"_id": order["_id"]})
            if latest and latest.get("payment_status") == "paid":
                if result.modified_count:
                    try:
                        send_order_status_android_push(latest, "payment_success")
                    except Exception as exc:
                        print("ANDROID TIMEOUT RECOVERY PUSH ERROR:", type(exc).__name__)
                enqueue_job(
                    "order_confirmation",
                    {"order_id": str(latest["_id"]), "email_kind": "payment_confirmation"},
                    dedupe_key=f"order-confirmation:{latest['_id']}",
                )
                enqueue_job(
                    "admin_order_alert",
                    {"order_id": str(latest["_id"])},
                    dedupe_key=f"admin-order-alert:{latest['_id']}",
                )
            continue

        # An authorized or newly-created attempt may still be settling/captured.
        # Keep it pending rather than sending a false payment-failed message.
        if any(payment.get("status") in {"created", "authorized"} for payment in payments):
            continue

        payment_failed_at = now()
        result = db.orders.update_one(
            {
                "_id": order["_id"],
                "payment_method": "razorpay",
                "payment_status": "payment_pending",
                "status": "payment_pending",
                "payment_created_at": {"$lt": cutoff},
            },
            {
                "$set": {
                    "payment_status": "failed",
                    "status": "payment_failed",
                    "updated_at": payment_failed_at,
                },
                "$push": {
                    "status_history": {
                        "status": "payment_failed",
                        "at": payment_failed_at,
                        "source": "payment_timeout_provider_checked",
                    }
                },
            },
        )

        if result.modified_count != 1:
            continue
        coupon_code = str((order.get("coupon") or {}).get("code") or "").strip().upper()
        if coupon_code:
            try:
                db.coupons.update_one(
                    {"code": coupon_code, "used_count": {"$gt": 0}},
                    {"$inc": {"used_count": -1}, "$set": {"updated_at": payment_failed_at}},
                )
            except Exception as exc:
                print("ABANDONED ORDER COUPON RELEASE ERROR:", type(exc).__name__)
        expired_count += 1
        latest = db.orders.find_one({"_id": order["_id"]})
        try:
            send_order_status_whatsapp(latest, "payment_failed")
        except Exception:
            pass

    return expired_count
def find_product_by_reference(reference: str, active_only: bool = True):
    """Resolve catalogue references sent by web/mobile clients: Mongo ID or product slug."""
    value = str(reference or "").strip()
    if not value:
        return None

    filters = {"is_active": True} if active_only else {}
    try:
        from bson import ObjectId
        product = db.products.find_one({"_id": ObjectId(value), **filters})
        if product:
            return product
    except Exception:
        pass

    # Prefer an explicitly stored slug when the product has one.
    product = db.products.find_one({"slug": value.lower(), **filters})
    if product:
        return product

    # Older catalogue records may not store a slug. Match a slug derived from
    # the product name so existing carts containing values like "chicken-pickle"
    # remain orderable without changing any stored product or order records.
    target = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    if not target:
        return None
    for candidate in db.products.find(filters):
        stored_slug = str(candidate.get("slug") or "").strip().lower()
        name_slug = re.sub(
            r"[^a-z0-9]+", "-", str(candidate.get("name") or "").lower()
        ).strip("-")
        if target == stored_slug or target == name_slug:
            return candidate
    return None


@app.post("/api/pricing/quote")
def pricing_quote(x: PricingQuoteIn):
    if not x.items:
        raise HTTPException(400, "Cart is empty")
    lines = []
    subtotal = 0.0
    regular_subtotal = 0.0
    product_discount = 0.0
    for it in x.items:
        try:
            product = find_product_by_reference(it.product_id, active_only=True)
        except Exception:
            product = None
        if not product:
            raise HTTPException(400, "Product unavailable")
        variant = next((v for v in product_catalog_variants(product) if str(v.get("weight")) == str(it.weight)), None)
        if not variant:
            raise HTTPException(400, f"Variant unavailable: {product.get('name', 'Product')} {it.weight}")
        pricing = variant_price_snapshot(product, variant)
        unit = float(pricing["price"])
        regular = float(pricing["regular_price"])
        line_total = unit * it.quantity
        line_regular = regular * it.quantity
        saved = max(0.0, line_regular - line_total) if pricing["offer_applied"] else 0.0
        subtotal += line_total
        regular_subtotal += line_regular
        product_discount += saved
        lines.append({
            "product_id": str(product["_id"]), "name": product.get("name", "Product"),
            "weight": it.weight, "quantity": it.quantity, "unit_price": round(unit, 2),
            "regular_price": round(regular, 2), "line_total": round(line_total, 2),
            "discount": round(saved, 2), "discount_percent": pricing["discount_percent"],
            "offer_applied": pricing["offer_applied"], "offer_label": pricing["offer_label"],
        })
    delivery_settings = db.settings.find_one({"key": "delivery"}) or {"enabled": False, "charge": 0}
    delivery = float(delivery_settings.get("charge", 0) or 0) if delivery_settings.get("enabled", False) else 0.0
    return {
        "items": lines, "subtotal": round(subtotal, 2),
        "regular_subtotal": round(regular_subtotal, 2),
        "product_discount": round(product_discount, 2),
        "delivery": round(delivery, 2), "total": round(subtotal + delivery, 2),
    }


@app.post("/api/orders")
def create_order(x:OrderIn,u=Depends(auth)):
    payment_method = str(x.payment_method or "cod").strip().lower()
    if payment_method not in {"cod", "razorpay"}:
        raise HTTPException(400, "Unsupported payment method")
    if x.is_bulk_order and payment_method != "razorpay":
        raise HTTPException(400, "Bulk orders require full online payment before production.")
    bulk_campaign = None
    bulk_minimum = 1
    if x.is_bulk_order and not x.bulk_campaign_id:
        raise HTTPException(409, "The festival campaign is unavailable. Please refresh the bulk storefront.")
    if x.is_bulk_order and x.bulk_campaign_id:
        try:
            bulk_campaign_oid = __import__("bson").ObjectId(x.bulk_campaign_id)
        except Exception:
            raise HTTPException(400, "Invalid festival bulk campaign.")
        bulk_campaign = db.bulk_order_campaigns.find_one({"_id": bulk_campaign_oid, "is_active": True})
        if not bulk_campaign:
            raise HTTPException(409, "This festival bulk campaign is no longer active.")
        if not bulk_campaign.get("storefront_enabled", False):
            raise HTTPException(409, "Festival bulk ordering has not opened yet.")
        bulk_minimum = max(1, int(bulk_campaign.get("minimum_packs", 10) or 10))
        start_at = parse_offer_datetime(bulk_campaign.get("start_at"))
        end_at = parse_offer_datetime(bulk_campaign.get("end_at"))
        if (start_at and start_at > now()) or (end_at and end_at < now()):
            raise HTTPException(409, "This festival bulk campaign is outside its ordering period.")
        if bulk_campaign.get("allow_direct_order") is False:
            raise HTTPException(400, "Direct bulk ordering is disabled for this campaign.")
    expire_abandoned_razorpay_orders()

    if not x.items: raise HTTPException(400,"Cart is empty")
    items=[]; subtotal=0.0; regular_subtotal=0.0; product_discount=0.0
    for it in x.items:
        if x.is_bulk_order and it.quantity < bulk_minimum:
            raise HTTPException(400, f"Each bulk product must meet the minimum of {bulk_minimum} packs.")
        try: p=find_product_by_reference(it.product_id, active_only=True)
        except: p=None
        if not p: raise HTTPException(400,"Product unavailable")
        if bulk_campaign:
            allowed_categories = bulk_campaign.get("categories") or []
            allowed_products = [str(value) for value in (bulk_campaign.get("product_ids") or [])]
            if allowed_categories and str(p.get("category") or "").casefold() not in {str(value).casefold() for value in allowed_categories}:
                raise HTTPException(400, "This product is not included in the selected festival catalogue.")
            if allowed_products and str(p.get("_id")) not in allowed_products:
                raise HTTPException(400, "This product is not included in the selected festival catalogue.")
        variant=next((v for v in product_catalog_variants(p) if str(v.get("weight"))==str(it.weight)),None)
        if not variant: raise HTTPException(400,f"Variant unavailable: {p['name']} {it.weight}")
        pricing=variant_price_snapshot(p,variant)
        custom_bulk_price = ((bulk_campaign or {}).get("bulk_prices") or {}).get(str(p["_id"]), {}).get(str(it.weight))
        if x.is_bulk_order and custom_bulk_price is not None:
            try:
                price = round_rupees(custom_bulk_price)
            except ValueError:
                raise HTTPException(503, "Festival bulk price configuration is invalid.")
            if price <= 0:
                raise HTTPException(400, "Festival bulk prices must be greater than zero.")
            regular = price
            line_discount = 0.0
        else:
            price=float(pricing["price"])
            regular=float(pricing["regular_price"])
            line_discount=float(pricing["discount"])*it.quantity if pricing["offer_applied"] else 0.0
        items.append({"product_id":p["_id"],"name":p["name"],"weight":it.weight,"quantity":it.quantity,"price":price,"regular_price":regular,"product_discount":round(line_discount,2),"offer_applied":bool(pricing["offer_applied"]) and custom_bulk_price is None,"offer_label":pricing["offer_label"] if custom_bulk_price is None else ""})
        subtotal+=price*it.quantity
        regular_subtotal+=regular*it.quantity
        product_discount+=line_discount
    subtotal = round_rupees(subtotal)
    regular_subtotal = round_rupees(regular_subtotal)
    product_discount = round_rupees(product_discount)

            # DELIVERY CHARGE
    delivery_settings = db.settings.find_one(
        {"key": "delivery"}
    ) or {
        "enabled": False,
        "charge": 0,
    }

    if delivery_settings.get("enabled", False):
        try:
            delivery = round_rupees(delivery_settings.get("charge", 0))
        except ValueError:
            raise HTTPException(503, "Delivery charge configuration is invalid")
        if delivery < 0:
            raise HTTPException(503, "Delivery charge configuration is invalid")
    else:
        delivery = 0.0

    # SERVER-AUTHORITATIVE COUPON CALCULATION
    coupon_code = (x.coupon_code or "").strip().upper()
    discount = 0.0
    coupon_snapshot = None
    coupon_max_uses = None
    if coupon_code:
        c = db.coupons.find_one({"code": coupon_code, "active": True})
        if not c:
            raise HTTPException(400, "Coupon not found or inactive")
        try:
            min_subtotal = round_rupees(c.get("min_subtotal", 0))
            coupon_max_uses = int(c.get("max_uses", 1))
            used_count = int(c.get("used_count", 0))
            discount_value = round_rupees(c.get("discount_value", 0))
        except (TypeError, ValueError):
            raise HTTPException(400, "Coupon configuration is invalid")
        if min_subtotal < 0 or coupon_max_uses < 1 or discount_value <= 0:
            raise HTTPException(400, "Coupon configuration is invalid")
        if subtotal < min_subtotal:
            raise HTTPException(400, f"Minimum order value is ₹{min_subtotal:.0f}")
        if used_count >= coupon_max_uses:
            raise HTTPException(400, "Coupon usage limit reached")
        schedule_error = coupon_schedule_error(c, now())
        if schedule_error:
            raise HTTPException(400, schedule_error)
        if c.get("discount_type") == "percent":
            if discount_value > 100:
                raise HTTPException(400, "Coupon configuration is invalid")
            discount = subtotal * discount_value / 100
        elif c.get("discount_type") == "fixed":
            discount = discount_value
        else:
            raise HTTPException(400, "Coupon configuration is invalid")
        if c.get("max_discount") is not None:
            try:
                max_discount = round_rupees(c["max_discount"])
            except ValueError:
                raise HTTPException(400, "Coupon configuration is invalid")
            if max_discount <= 0:
                raise HTTPException(400, "Coupon configuration is invalid")
            discount = min(discount, max_discount)
        discount = round_rupees(min(discount, subtotal))
        coupon_snapshot = {
            "code": coupon_code,
            "discount": discount,
            "discount_type": c.get("discount_type"),
            "discount_value": discount_value,
        }
    total = round_rupees(max(0, subtotal - discount + delivery))

    # DELIVERY ADDRESS
    shipping = None

    if x.address_id:
        try:
            a = db.addresses.find_one({
                "_id": __import__("bson").ObjectId(x.address_id),
                "user_id": {"$in": _customer_address_owner_ids(u)}
            })
        except:
            a = None

        if not a:
            raise HTTPException(400, "Address not found")

        shipping = {
            k: a.get(k)
            for k in [
                "label",
                "name",
                "phone",
                "address",
                "city",
                "state",
                "pincode"
            ]
        }

    if not shipping:
        raise HTTPException(400, "Delivery address required")

    # The current account phone is authoritative. A stale saved-address
    # phone must never override it when an order is created.
    account_phone = str(u.get("phone") or "").strip()
    if not normalize_indian_mobile(account_phone):
        raise HTTPException(
            400,
            "Your account does not have a valid mobile number. Please update it before placing an order.",
        )

    shipping["phone"] = account_phone

    customer_name = (
        u.get("name")
        or u.get("full_name")
        or u.get("username")
        or shipping.get("name")
        or "Customer"
    )

    customer_email = u.get("email", "")
    # Persist the current account phone, never a stale address phone.
    customer_phone = account_phone

    d = {
        "order_number": order_number(),
        "user_id": u["_id"],
        "customer_name": customer_name,
        "email": customer_email,
        "phone": customer_phone,
        "shipping": shipping,
        "items": items,
        "subtotal": round(subtotal, 2),
        "regular_subtotal": round(regular_subtotal, 2),
        "product_discount": round(product_discount, 2),
        "delivery_charge": round_rupees(delivery),
        "discount": round_rupees(discount),
        "coupon": coupon_snapshot,
        "total": total,
        "payment_method": payment_method,
        "payment_status": (
    "pending" if payment_method == "cod" else "payment_pending"
),

"payment_created_at": (
    now() if payment_method == "razorpay" else None
),
"payment_verified_at": None,
"cod_collected_at": None,

"status": (
    "pending"
    if payment_method == "cod"
    else "payment_pending"
),
"notes": x.notes,
        "is_bulk_order": bool(x.is_bulk_order),
        "bulk_campaign_id": bulk_campaign.get("_id") if bulk_campaign else None,
        "bulk_campaign_name": bulk_campaign.get("name") if bulk_campaign else ("Festival Bulk Order" if x.is_bulk_order else None),
        "bulk_order_status": "awaiting_payment" if x.is_bulk_order else None,
        "production_status": "blocked_pending_payment" if x.is_bulk_order else None,
"created_at": now(),
"updated_at": now(),

"status_history": [
    {
        "status": (
    "pending"
    if payment_method == "cod"
    else "payment_pending"
),
        "at": now(),
        "source": "order_created",
    }
]
    }
    if payment_method == "razorpay":
        rz = razorpay.Client(
            auth=(
                os.getenv("RAZORPAY_KEY_ID", ""),
                os.getenv("RAZORPAY_KEY_SECRET", "")
            )
        )

        ro = rz.order.create({
            "amount": rupees_to_paise(total),
            "currency": "INR",
            "receipt": d["order_number"],
            "notes": {
                "order_number": str(d["order_number"])[:256],
                "customer_name": str(d.get("customer_name") or "")[:256],
                "customer_phone": str(d.get("phone") or "")[:256],
                "customer_email": str(d.get("email") or "")[:256],
                "delivery_address": ", ".join(str(d.get("shipping", {}).get(k) or "") for k in ("address", "city", "state", "pincode"))[:256],
                "items_summary": ", ".join(f"{item.get('name', 'Item')} {item.get('weight', '')} x{item.get('quantity', 1)}" for item in d.get("items", []))[:256],
            }
        })

        d["razorpay_order_id"] = ro["id"]

    r = db.orders.insert_one(d)
    d["_id"] = r.inserted_id
    if coupon_snapshot:
        try:
            reservation = db.coupons.update_one(
                {
                    "code": coupon_code,
                    "active": True,
                    "$or": [
                        {"used_count": {"$lt": coupon_max_uses}},
                        {"used_count": {"$exists": False}},
                        {"used_count": None},
                    ],
                },
                {
                    "$inc": {"used_count": 1},
                    "$set": {"updated_at": now()},
                },
            )
        except Exception as exc:
            db.orders.delete_one({"_id": r.inserted_id})
            print("COUPON USAGE RESERVATION ERROR:", type(exc).__name__)
            raise HTTPException(503, "Coupon could not be reserved. Please retry.")
        if reservation.matched_count != 1:
            db.orders.delete_one({"_id": r.inserted_id})
            raise HTTPException(409, "Coupon usage limit reached. Please retry.")
    if payment_method == "cod":
        record_customer_order_notification(d, "payment_cod_pending")
    try:
        send_order_status_android_push(d, d["status"])
    except Exception as exc:
        print("ANDROID ORDER CREATED PUSH ERROR:", type(exc).__name__)

    # Shiprocket creation is ALWAYS manual from the Admin panel.
    # Customer order/payment status is independent from Shiprocket status.
    shiprocket_result = {
        "ok": True,
        "pending": True,
        "reason": (
            "waiting_for_admin_shipment_creation"
            if payment_method == "cod"
            else "waiting_for_razorpay_payment"
        ),
    }

    if payment_method == "cod":
        enqueue_job("order_confirmation", {"order_id": str(d["_id"]), "email_kind": "order_confirmation"}, dedupe_key=f"order-confirmation:{d['_id']}")
        enqueue_job("admin_order_alert", {"order_id": str(d["_id"])}, dedupe_key=f"admin-order-alert:{d['_id']}")
        email_result = {"queued": True}
    else:
        email_result = {"sent": False, "reason": "waiting_for_payment"}

    return {
        "id": str(r.inserted_id),
        "order_number": d["order_number"],
        "amount": rupees_to_paise(total),
        "currency": "INR",
        "razorpay_order_id": d.get("razorpay_order_id"),
        "key_id": os.getenv("RAZORPAY_KEY_ID"),
        "status": d["status"],
        "email": email_result,
        "shiprocket": shiprocket_result,
    }
@app.post("/api/orders/{oid}/verify-payment")
def verify_payment(
    oid: str,
    payload: dict,
    u=Depends(auth)
):
    try:
        object_id = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(404, "Order not found")

    order = db.orders.find_one({
        "_id": object_id,
        "user_id": u["_id"],
    })

    if not order:
        raise HTTPException(404, "Order not found")

    razorpay_order_id = payload.get("razorpay_order_id")
    razorpay_payment_id = payload.get("razorpay_payment_id")
    razorpay_signature = payload.get("razorpay_signature")

    if not all([
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
    ]):
        raise HTTPException(
            400,
            "Incomplete Razorpay payment response"
        )

    # ---------------------------------------------
    # 1. MUST MATCH OUR STORED RAZORPAY ORDER
    # ---------------------------------------------

    if razorpay_order_id != order.get("razorpay_order_id"):
        raise HTTPException(
            400,
            "Razorpay order mismatch"
        )

    try:
        rz = razorpay.Client(
            auth=(
                os.getenv("RAZORPAY_KEY_ID", ""),
                os.getenv("RAZORPAY_KEY_SECRET", "")
            )
        )

        # -----------------------------------------
        # 2. VERIFY CHECKOUT SIGNATURE
        # -----------------------------------------

        rz.utility.verify_payment_signature({
            "razorpay_order_id": razorpay_order_id,
            "razorpay_payment_id": razorpay_payment_id,
            "razorpay_signature": razorpay_signature,
        })

        # -----------------------------------------
        # 3. FETCH REAL PAYMENT FROM RAZORPAY
        # -----------------------------------------

        payment = rz.payment.fetch(
            razorpay_payment_id
        )

        if payment.get("order_id") != razorpay_order_id:
            raise HTTPException(
                400,
                "Payment order mismatch"
            )

        expected_amount = int(
            rupees_to_paise(order["total"])
        )

        actual_amount = int(
            payment.get("amount", 0)
        )

        if actual_amount != expected_amount:
            raise HTTPException(
                400,
                "Payment amount mismatch"
            )

        if payment.get("status") != "captured":
            raise HTTPException(
                400,
                "Payment has not been captured"
            )

    except HTTPException:
        # A verification error alone does not prove payment failed.
        raise

    except Exception as e:
        # Preserve the order status when verification cannot complete.
        raise HTTPException(
            400,
            "Payment verification failed"
        )

    # ---------------------------------------------
    # 4. ATOMICALLY MARK ORDER PAID ONCE
    # ---------------------------------------------
    payment_verified_at = now()

    result = db.orders.update_one(
        {
            "_id": order["_id"],
            "payment_method": "razorpay",
            "razorpay_order_id": razorpay_order_id,
            "payment_status": "payment_pending",
            "status": "payment_pending",
        },
        {
            "$set": {
                "payment_status": "paid",
                "payment_id": razorpay_payment_id,
                "payment_verified_at": payment_verified_at,
                "status": "confirmed",
                "updated_at": payment_verified_at,
            },
            "$push": {
                "status_history": {
                    "status": "confirmed",
                    "at": payment_verified_at,
                    "source": "razorpay_verify",
                }
            },
        },
    )

    order = db.orders.find_one({"_id": order["_id"]})

    if not order:
        raise HTTPException(404, "Order not found")

    if result.modified_count == 0:
        if (
            order.get("payment_status") != "paid"
            or order.get("payment_id") != razorpay_payment_id
        ):
            raise HTTPException(
                409,
                "Order payment state changed; please refresh and check your order"
            )

    if order.get("is_bulk_order") and order.get("bulk_enquiry_id"):
        db.bulk_order_enquiries.update_one(
            {"_id": order["bulk_enquiry_id"], "quote_paid_order_id": order["_id"]},
            {"$set": {"status": "converted", "paid_at": payment_verified_at, "updated_at": payment_verified_at}}
        )
        db.orders.update_one(
            {"_id": order["_id"], "payment_status": "paid"},
            {"$set": {"bulk_order_status": "paid_awaiting_production", "production_status": "scheduled", "updated_at": payment_verified_at}}
        )
        order = db.orders.find_one({"_id": order["_id"]}) or order

    # Store and push the successful payment event once payment verification succeeds.
    try:
        send_order_status_android_push(order, "payment_success")
    except Exception as exc:
        print("ANDROID PAYMENT SUCCESS PUSH ERROR:", type(exc).__name__)

    # ---------------------------------------------
    # 5. SHIPROCKET CREATION IS MANUAL
    # ---------------------------------------------
    shiprocket_result = {
        "ok": True,
        "pending": True,
        "reason": "waiting_for_admin_shipment_creation",
    }

    # ---------------------------------------------
    # 6. QUEUE CUSTOMER + ADMIN CONFIRMATIONS
    # ---------------------------------------------
    enqueue_job("order_confirmation", {"order_id": str(order["_id"]), "email_kind": "payment_confirmation"}, dedupe_key=f"order-confirmation:{order['_id']}")
    enqueue_job("admin_order_alert", {"order_id": str(order["_id"])}, dedupe_key=f"admin-order-alert:{order['_id']}")

    return {
        "verified": True,
        "order": clean_doc(order),
        "shiprocket": shiprocket_result,
    }

@app.post("/api/orders/{oid}/reconcile-payment")
def reconcile_razorpay_payment(oid: str, u=Depends(auth)):
    """
    Recover a UPI payment when Android's external-app return callback is
    incomplete. The server checks Razorpay's authenticated order-payments
    API; the client cannot mark an order paid by supplying its own status.
    """
    try:
        object_id = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(404, "Order not found")

    order = db.orders.find_one({"_id": object_id, "user_id": u["_id"]})
    if not order:
        raise HTTPException(404, "Order not found")
    if order.get("payment_method") != "razorpay" or not order.get("razorpay_order_id"):
        raise HTTPException(400, "This is not a Razorpay order")

    # Idempotent success: a webhook or signature verification may already
    # have confirmed the same order while the app was returning from UPI.
    if order.get("payment_status") == "paid" and order.get("status") == "confirmed":
        # Stable dedupe keys safely restore confirmation jobs if callbacks raced.
        enqueue_job(
            "order_confirmation",
            {"order_id": str(order["_id"]), "email_kind": "payment_confirmation"},
            dedupe_key=f"order-confirmation:{order['_id']}",
        )
        enqueue_job(
            "admin_order_alert",
            {"order_id": str(order["_id"])},
            dedupe_key=f"admin-order-alert:{order['_id']}",
        )
        return {"verified": True, "paid": True, "order": clean_doc(order)}

    try:
        rz = razorpay.Client(auth=(
            os.getenv("RAZORPAY_KEY_ID", ""),
            os.getenv("RAZORPAY_KEY_SECRET", ""),
        ))
        payment_list = rz.order.payments(order["razorpay_order_id"])
        payments = payment_list.get("items", []) if isinstance(payment_list, dict) else []
    except Exception as exc:
        print("RAZORPAY PAYMENT RECONCILIATION ERROR:", type(exc).__name__)
        raise HTTPException(502, "Unable to check payment status with Razorpay. Please retry.")

    expected_amount = rupees_to_paise(order.get("total", 0))
    captured = next((
        payment for payment in payments
        if payment.get("status") == "captured"
        and payment.get("order_id") == order.get("razorpay_order_id")
        and int(payment.get("amount", 0) or 0) == expected_amount
    ), None)

    if not captured:
        return {
            "verified": False,
            "paid": False,
            "status": order.get("payment_status") or "payment_pending",
            "message": "Razorpay has not confirmed a captured payment yet.",
        }

    payment_id = captured.get("id")
    paid_at = now()
    result = db.orders.update_one(
        {
            "_id": order["_id"],
            "payment_method": "razorpay",
            "razorpay_order_id": order["razorpay_order_id"],
            "$or": [
                {"payment_status": {"$ne": "paid"}},
                {"status": {"$ne": "confirmed"}},
            ],
        },
        {
            "$set": {
                "payment_status": "paid",
                "payment_id": payment_id,
                "payment_verified_at": paid_at,
                "status": "confirmed",
                "updated_at": paid_at,
            },
            "$push": {
                "status_history": {
                    "status": "confirmed",
                    "at": paid_at,
                    "source": "razorpay_server_reconciliation",
                }
            },
        },
    )
    order = db.orders.find_one({"_id": order["_id"]})
    if not order or order.get("payment_status") != "paid" or order.get("payment_id") != payment_id:
        raise HTTPException(409, "Payment was captured but the order state needs support review.")

    if result.modified_count:
        try:
            send_order_status_android_push(order, "payment_success")
        except Exception as exc:
            print("ANDROID RECONCILED PAYMENT PUSH ERROR:", type(exc).__name__)

    # Stable dedupe keys make notification enqueueing safe when webhook,
    # signature verification and app-resume reconciliation race one another.
    enqueue_job(
        "order_confirmation",
        {"order_id": str(order["_id"]), "email_kind": "payment_confirmation"},
        dedupe_key=f"order-confirmation:{order['_id']}",
    )
    enqueue_job(
        "admin_order_alert",
        {"order_id": str(order["_id"])},
        dedupe_key=f"admin-order-alert:{order['_id']}",
    )

    return {"verified": True, "paid": True, "order": clean_doc(order)}


@app.get("/api/orders/mine")
def my_orders(u=Depends(auth)):
    # Match orders to the authenticated customer using the canonical Mongo ID
    # first. Older website/app records may instead have stored the account
    # email in user_id, or may have the correct email field but a missing or
    # legacy user_id. Email matching is exact (case-insensitive) and scoped
    # to the verified email on the authenticated account.
    account_ids = [u["_id"], str(u["_id"])]
    account_email = str(u.get("email") or "").strip()
    owner_conditions = [{"user_id": {"$in": account_ids}}]
    if account_email:
        normalized_email = account_email.lower()
        account_ids.append(normalized_email)
        owner_conditions.append({
            "email": {
                "$regex": "^" + re.escape(normalized_email) + "$",
                "$options": "i",
            }
        })

    visible_status = {"status": {"$nin": ["cancelled", "canceled", "payment_failed"]}}
    legacy_cod_values = [
        "cod", "COD", "Cash on Delivery", "cash on delivery",
        "cash_on_delivery", "cash",
    ]
    cod_payment_fields = {
        "$or": [
            {"payment_method": {"$in": legacy_cod_values}},
            {"payment": {"$in": legacy_cod_values}},
            {"paymentMethod": {"$in": legacy_cod_values}},
        ]
    }

    query = {
        "$and": [
            {"$or": owner_conditions},
            {
                "$or": [
                    # COD orders are visible as soon as they are placed.
                    {"$and": [cod_payment_fields, visible_status]},
                    # Online orders remain visible while payment is pending,
                    # then continue to appear after successful payment.
                    {
                        "$and": [
                            {
                                "$or": [
                                    {"payment_status": {"$in": ["payment_pending", "pending", "paid", "success", "completed"]}},
                                    {"status": "payment_pending"},
                                ]
                            },
                            visible_status,
                        ]
                    },
                ]
            },
        ]
    }

    orders = db.orders.find(query).sort("created_at", DESCENDING)
    return [clean_doc(x) for x in orders]
@app.get("/api/orders/track/{tracking_id}")
def track(tracking_id: str):
    tracking_id = tracking_id.strip()
    if not tracking_id or len(tracking_id) > 64 or not re.fullmatch(r"[A-Za-z0-9-]+", tracking_id):
        raise HTTPException(404, "Order or AWB not found")

    o = db.orders.find_one({
        "$or": [
            {"order_number": tracking_id},
            {"awb": tracking_id},
            {"awb_code": tracking_id},
        ]
    })

    if not o:
        raise HTTPException(404, "Order or AWB not found")

    # Never expose abandoned/unpaid Razorpay orders
    if (
        str(o.get("payment_method", "")).lower() == "razorpay"
        and str(o.get("payment_status", "")).lower() != "paid"
    ):
        raise HTTPException(404, "Order or AWB not found")

    if str(o.get("status", "")).lower() == "cancelled":
        raise HTTPException(404, "Order or AWB not found")

    # Public response is an explicit allowlist; never serialize the order document.
    return clean_doc(public_tracking_payload(o))

@app.get("/api/orders/{oid}")
def my_order(oid: str, u=Depends(auth)):
    try:
        object_id = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(404, "Order not found")

    o = db.orders.find_one({
        "_id": object_id,
        "user_id": u["_id"],
    })

    if not o:
        raise HTTPException(404, "Order not found")

    payment_method = str(
        o.get("payment_method", "")
    ).lower()

    payment_status = str(
        o.get("payment_status", "")
    ).lower()

    if payment_method == "razorpay":
        if payment_status != "paid":
            raise HTTPException(404, "Order not found")

    if o.get("status") == "cancelled":
        raise HTTPException(404, "Order not found")

    return clean_doc(o)
# ---------- DELIVERY SETTINGS ----------

DEFAULT_DELIVERY_SETTINGS = {
    "enabled": False,
    "charge": 0,
}


@app.get("/api/delivery-settings")
def get_delivery_settings():
    settings = db.settings.find_one({"key": "delivery"})

    if not settings:
        settings = {
            "key": "delivery",
            "enabled": False,
            "charge": 0,
        }
        db.settings.insert_one(settings)

    return {
        "enabled": bool(settings.get("enabled", False)),
        "charge": float(settings.get("charge", 0)),
    }


@app.get("/api/admin/delivery-settings")
def admin_get_delivery_settings(u=Depends(admin_user)):
    settings = db.settings.find_one({"key": "delivery"})

    if not settings:
        settings = {
            "key": "delivery",
            "enabled": False,
            "charge": 0,
        }
        db.settings.insert_one(settings)

    return {
        "enabled": bool(settings.get("enabled", False)),
        "charge": float(settings.get("charge", 0)),
    }


@app.put("/api/admin/delivery-settings")
def admin_update_delivery_settings(
    x: dict,
    u=Depends(admin_user),
):
    enabled = bool(x.get("enabled", False))

    try:
        charge = float(x.get("charge", 0))
    except:
        raise HTTPException(
            status_code=400,
            detail="Invalid delivery charge"
        )

    if charge < 0:
        raise HTTPException(
            status_code=400,
            detail="Delivery charge cannot be negative"
        )

    db.settings.update_one(
        {"key": "delivery"},
        {
            "$set": {
                "key": "delivery",
                "enabled": enabled,
                "charge": charge,
                "updated_at": now(),
            }
        },
        upsert=True,
    )

    return {
        "ok": True,
        "enabled": enabled,
        "charge": charge,
    }
# ---------- ADMIN CONTROL CENTER ----------
@app.get("/api/admin/stats")
def stats(u=Depends(admin_user)):
    orders=list(db.orders.find({})); users=db.users.count_documents({"role":"customer"}); products=db.products.count_documents({})
    totals={s:db.orders.count_documents({"status":s}) for s in STATUS}
    revenue=sum(float(o.get("total",0)) for o in orders if o.get("payment_status")=="paid" or (o.get("payment_method")=="cod" and o.get("status")=="delivered"))
    cod=sum(float(o.get("total",0)) for o in orders if o.get("payment_method")=="cod" and o.get("payment_status")!="paid")
    india_now = datetime.now(IST)
    india_day_start = india_now.replace(hour=0, minute=0, second=0, microsecond=0)
    day_start_utc = india_day_start.astimezone(timezone.utc)
    day_end_utc = (india_day_start + timedelta(days=1)).astimezone(timezone.utc)
    today_orders = db.orders.count_documents({"created_at": {"$gte": day_start_utc, "$lt": day_end_utc}})
    return {"total_orders":len(orders),"today_orders":today_orders,"total_users":users,"total_products":products,"total_revenue":revenue,"pending_cod":cod,"paid_orders":db.orders.count_documents({"payment_status":"paid"}),"failed_payments":db.orders.count_documents({"payment_status":"failed"}),**totals}
@app.get("/api/admin/orders")
def admin_orders(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.orders.find({}).sort("created_at",DESCENDING)]


@app.post("/api/admin/orders/by-number/{order_number}/reconcile-payment")
def admin_reconcile_razorpay_order_by_number(order_number: str, u=Depends(admin_user)):
    """
    Admin-only recovery for an existing Razorpay order whose local status was
    incorrectly timed out. The order is marked paid only after Razorpay's
    authenticated API confirms a captured payment with matching order ID and
    exact amount. The public order number is used so support does not need the
    internal MongoDB ObjectId.
    """
    order = db.orders.find_one({"order_number": order_number})
    if not order:
        raise HTTPException(404, "Order not found")
    if str(order.get("payment_method") or "").lower() != "razorpay" or not order.get("razorpay_order_id"):
        raise HTTPException(400, "This is not a Razorpay order")

    if order.get("payment_status") == "paid" and order.get("status") == "confirmed":
        enqueue_job(
            "order_confirmation",
            {"order_id": str(order["_id"]), "email_kind": "payment_confirmation"},
            dedupe_key=f"order-confirmation:{order['_id']}",
        )
        enqueue_job(
            "admin_order_alert",
            {"order_id": str(order["_id"])},
            dedupe_key=f"admin-order-alert:{order['_id']}",
        )
        return {"verified": True, "paid": True, "order": clean_doc(order)}

    try:
        rz = razorpay.Client(auth=(
            os.getenv("RAZORPAY_KEY_ID", ""),
            os.getenv("RAZORPAY_KEY_SECRET", ""),
        ))
        payment_list = rz.order.payments(order["razorpay_order_id"])
        payments = payment_list.get("items", []) if isinstance(payment_list, dict) else []
    except Exception as exc:
        print("ADMIN RAZORPAY RECOVERY ERROR:", type(exc).__name__)
        raise HTTPException(502, "Unable to verify payment with Razorpay. No order changes were made.")

    expected_amount = rupees_to_paise(order.get("total", 0))
    captured = next((
        payment for payment in payments
        if payment.get("status") == "captured"
        and payment.get("order_id") == order.get("razorpay_order_id")
        and int(payment.get("amount", 0) or 0) == expected_amount
    ), None)
    if not captured:
        raise HTTPException(409, "Razorpay has not confirmed a matching captured payment. No order changes were made.")

    payment_id = captured.get("id")
    paid_at = now()
    result = db.orders.update_one(
        {
            "_id": order["_id"],
            "payment_method": "razorpay",
            "razorpay_order_id": order["razorpay_order_id"],
            "status": {"$in": ["payment_failed", "payment_pending", "pending"]},
            "payment_status": {"$ne": "paid"},
        },
        {
            "$set": {
                "payment_status": "paid",
                "payment_id": payment_id,
                "payment_verified_at": paid_at,
                "status": "confirmed",
                "updated_at": paid_at,
                "payment_recovered_by_admin": str(u.get("email") or ""),
            },
            "$push": {
                "status_history": {
                    "status": "confirmed",
                    "at": paid_at,
                    "by": u.get("email"),
                    "source": "admin_razorpay_provider_reconciliation",
                }
            },
        },
    )
    order = db.orders.find_one({"_id": order["_id"]})
    if not order or order.get("payment_status") != "paid" or order.get("payment_id") != payment_id:
        raise HTTPException(409, "Payment is captured, but the order changed concurrently. Please refresh and verify the order.")

    if result.modified_count:
        try:
            send_order_status_android_push(order, "payment_success")
        except Exception as exc:
            print("ADMIN RAZORPAY RECOVERY PUSH ERROR:", type(exc).__name__)

    enqueue_job(
        "order_confirmation",
        {"order_id": str(order["_id"]), "email_kind": "payment_confirmation"},
        dedupe_key=f"order-confirmation:{order['_id']}",
    )
    enqueue_job(
        "admin_order_alert",
        {"order_id": str(order["_id"])},
        dedupe_key=f"admin-order-alert:{order['_id']}",
    )
    return {"verified": True, "paid": True, "order": clean_doc(order)}
@app.get("/api/admin/orders/{oid}")
def admin_order(oid:str,u=Depends(admin_user)):
    try: o=db.orders.find_one({"_id":__import__("bson").ObjectId(oid)})
    except: o=None
    if not o: raise HTTPException(404,"Order not found")
    customer=db.users.find_one({"_id":o.get("user_id")}) if o.get("user_id") else None
    o["customer_account"]=clean_doc(customer)
    o["email_logs"]=[clean_doc(x) for x in db.email_logs.find({"order_id":o["_id"]}).sort("created_at",DESCENDING)]
    return clean_doc(o)
@app.put("/api/admin/orders/{oid}/status")
def admin_status(oid:str,x:StatusIn,u=Depends(admin_user)):
    if x.status not in STATUS: raise HTTPException(400,"Invalid status")
    o=db.orders.find_one({"_id":__import__("bson").ObjectId(oid)})
    if not o: raise HTTPException(404,"Order not found")

    if (
        str(o.get("payment_method", "")).lower() == "razorpay"
        and str(o.get("payment_status", "")).lower() != "paid"
        and x.status not in ["payment_pending", "payment_failed", "cancelled"]
    ):
        raise HTTPException(
            400,
            "Razorpay payment must be successfully captured before processing this order"
        )
    status_at = now()

    db.orders.update_one(
        {"_id": o["_id"]},
        {
            "$set": {
                "status": x.status,
                "updated_at": status_at,
            },
            "$push": {
                "status_history": {
                    "status": x.status,
                    "at": status_at,
                    "by": u["email"],
                    "source": "admin",
                }
            },
        }
    )
    o=db.orders.find_one({"_id":o["_id"]})
    if o.get("email"):
        send_email(o, f"order_{x.status}")
    send_order_status_whatsapp(o, x.status)
    send_order_sms(o, x.status)
    return clean_doc(o)
@app.post("/api/admin/orders/{oid}/cod-collected")
def cod_collected(oid: str, u=Depends(admin_user)):
    try:
        o = db.orders.find_one({
            "_id": __import__("bson").ObjectId(oid)
        })
    except Exception:
        o = None

    if not o:
        raise HTTPException(404, "Order not found")

    if o.get("payment_method") != "cod":
        raise HTTPException(
            400,
            "This order is not a COD order"
        )

    if o.get("payment_status") == "paid":
        return {
            "ok": True,
            "already_collected": True,
            "order": clean_doc(o)
        }

    collected_at = now()

    db.orders.update_one(
        {"_id": o["_id"]},
        {
            "$set": {
                "payment_status": "paid",
                "cod_collected_at": collected_at,
                "payment_verified_at": collected_at,
                "updated_at": collected_at,
            },
            "$push": {
                "status_history": {
                    "status": "payment_collected",
                    "at": collected_at,
                    "source": "admin_cod_collected",
                    "by": u["email"],
                }
            },
        },
    )

    o = db.orders.find_one({"_id": o["_id"]})

    if o.get("email"):
        send_email(o, "payment_confirmation")

    # COD collection is a meaningful customer-facing order update.
    try:
        send_order_status_whatsapp(o, "payment_collected")
        send_order_sms(o, "payment_collected")
    except Exception:
        pass

    return {
        "ok": True,
        "order": clean_doc(o)
    }
@app.get("/api/admin/customers")
def customers(u=Depends(admin_user)):
    out=[]
    for c in db.users.find({"role":"customer"}).sort("created_at",DESCENDING):
        n=db.orders.count_documents({"user_id":c["_id"]}); spent=sum(float(o.get("total",0)) for o in db.orders.find({"user_id":c["_id"],"payment_status":"paid"}))
        c=clean_doc(c); c.update({"order_count":n,"total_spent":spent}); c.pop("password_hash",None); out.append(c)
    return out
@app.get("/api/admin/customers/{cid}")
def customer_detail(cid:str,u=Depends(admin_user)):
    try: c=db.users.find_one({"_id":__import__("bson").ObjectId(cid),"role":"customer"})
    except: c=None
    if not c: raise HTTPException(404,"Customer not found")
    orders=[clean_doc(x) for x in db.orders.find({"user_id":c["_id"]}).sort("created_at",DESCENDING)]
    total=sum(float(o.get("total",0)) for o in orders if o.get("payment_status")=="paid")
    c=clean_doc(c); c.pop("password_hash",None); c.update({"order_count":len(orders),"total_spent":total,"orders":orders})
    return c
@app.get("/api/admin/email-logs")
def email_logs(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.email_logs.find({}).sort("created_at",DESCENDING).limit(500)]
@app.get("/api/admin/products")
def admin_products(u=Depends(admin_user)):
    return [clean_product_doc(x) for x in db.products.find({}).sort("created_at",DESCENDING)]
    # ---------- ADMIN DATABASE COLLECTIONS ----------
# Collections containing authentication credentials, OTP challenges, or
# server-side sessions are intentionally unavailable through the generic
# Admin collection browser. Sanitizing individual fields is not sufficient
# protection for these security-critical records.
ADMIN_COLLECTIONS = {
    "addresses",
    "messages",
    "users",
    "settings",
    "security_events",
    "notification_jobs",
}

@app.get("/api/admin/collection/{collection}")
def admin_collection(collection: str, u=Depends(admin_user)):
    if collection not in ADMIN_COLLECTIONS:
        raise HTTPException(404, "Collection not available")

    docs = list(db[collection].find({}).sort("_id", DESCENDING))

    # The allowlist above excludes authentication collections entirely.
    # All remaining documents still pass through recursive field sanitization.
    if collection == "notification_jobs":
        for document in docs:
            document.pop("payload", None)

    return [clean_doc(document) for document in docs]

def verify_razorpay_webhook_signature(raw, signature, secret):
    if not secret:
        raise HTTPException(
            503,
            "Razorpay webhook verification is not configured"
        )

    expected = hmac.new(
        secret.encode(),
        raw,
        hashlib.sha256
    ).hexdigest()

    if not signature or not hmac.compare_digest(expected, signature):
        raise HTTPException(
            401,
            "Invalid Razorpay webhook signature"
        )

# ---------- RAZORPAY WEBHOOK ----------
@app.post("/api/webhooks/razorpay")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: Optional[str] = Header(None)
):
    raw = await request.body()
    secret = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")

    # Fail closed: never process unsigned Razorpay webhooks.
    verify_razorpay_webhook_signature(
        raw,
        x_razorpay_signature,
        secret
    )

    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(
            400,
            "Invalid webhook payload"
        )

    event = payload.get("event", "")
    ent = payload.get("payload", {})

    payment = ent.get(
        "payment", {}
    ).get(
        "entity", {}
    )

    razorpay_order_id = (
        payment.get("order_id")
        or ent.get("order", {})
        .get("entity", {})
        .get("id")
    )

    if not razorpay_order_id:
        return {"ok": True}

    order = db.orders.find_one({
        "razorpay_order_id": razorpay_order_id
    })

    if not order:
        return {"ok": True}

    # Only process payment events with a payment entity
    if event == "payment.captured":
        payment_id = payment.get("id")
        payment_order_id = payment.get("order_id")
        payment_status = payment.get("status")
        payment_amount = payment.get("amount")

        # Validate the captured payment against the stored order.
        try:
            expected_amount = rupees_to_paise(order["total"])
            actual_amount = int(payment_amount)
        except (KeyError, TypeError, ValueError):
            return {"ok": False, "reason": "invalid_payment_amount"}

        if (
            not payment_id
            or payment_order_id != order.get("razorpay_order_id")
            or payment_status != "captured"
            or actual_amount != expected_amount
        ):
            return {"ok": False, "reason": "payment_validation_failed"}

        # Only transition a pending Razorpay order once.
        webhook_paid_at = now()
        result = db.orders.update_one(
            {
                "_id": order["_id"],
                "payment_method": "razorpay",
                "razorpay_order_id": payment_order_id,
                "payment_status": "payment_pending",
                "status": "payment_pending",
            },
            {
                "$set": {
                    "payment_status": "paid",
                    "payment_id": payment_id,
                    "payment_verified_at": webhook_paid_at,
                    "status": "confirmed",
                    "updated_at": webhook_paid_at,
                },
                "$push": {
                    "status_history": {
                        "status": "confirmed",
                        "at": webhook_paid_at,
                        "source": "razorpay_webhook",
                    }
                },
            },
        )

        order = db.orders.find_one({"_id": order["_id"]})

        if not order:
            raise HTTPException(404, "Order not found")

        if result.modified_count == 0:
            # A duplicate is safe only when this same payment is recorded.
            if (
                order.get("payment_status") != "paid"
                or order.get("payment_id") != payment_id
            ):
                return {"ok": False, "reason": "order_state_conflict"}

        # Persist the same payment event for the app feed and opted-in Android devices.
        try:
            send_order_status_android_push(order, "payment_success")
        except Exception as exc:
            print("ANDROID WEBHOOK PAYMENT PUSH ERROR:", type(exc).__name__)

        # Queue customer and admin notifications after a validated payment.
        # Dedupe keys prevent duplicate notifications across checkout and webhook.
        enqueue_job(
            "order_confirmation",
            {
                "order_id": str(order["_id"]),
                "email_kind": "payment_confirmation",
            },
            dedupe_key=f"order-confirmation:{order['_id']}",
        )
        enqueue_job(
            "admin_order_alert",
            {"order_id": str(order["_id"])},
            dedupe_key=f"admin-order-alert:{order['_id']}",
        )

    elif event == "order.paid":
        # Wait for payment.captured with validated payment details.
        return {"ok": True, "event": event, "ignored": True}

    return {
        "ok": True,
        "event": event
    }

# ---------- SHIPROCKET ----------
def shiprocket_token():
    """
    Authenticate with Shiprocket using the API-user credentials stored
    in the backend environment.

    IMPORTANT:
    - Never log the password.
    - Never log the returned bearer token.
    - Shiprocket authentication is performed only when an Admin action
      explicitly needs Shiprocket.
    """
    email = str(os.getenv("SHIPROCKET_EMAIL", "")).strip()
    password = os.getenv("SHIPROCKET_PASSWORD", "")

    if not email or not password:
        raise HTTPException(
            status_code=500,
            detail="Shiprocket API credentials are not configured"
        )

    url = "https://apiv2.shiprocket.in/v1/external/auth/login"

    try:
        response = requests.post(
            url,
            json={
                "email": email,
                "password": password,
            },
            timeout=20,
        )
    except requests.RequestException as exc:
        print(
            f"[SHIPROCKET] auth network error: {type(exc).__name__}: {exc}"
        )
        raise HTTPException(
            status_code=502,
            detail="Could not connect to Shiprocket authentication service"
        )

    print(
        "[SHIPROCKET] auth "
        f"status={response.status_code} "
        f"content_type={response.headers.get('content-type', '')}"
    )

    if response.status_code >= 400:
        # Safe: response body only. Password/token are never logged.
        print("[SHIPROCKET] authentication failed; upstream response body redacted")

        raise HTTPException(
            status_code=502,
            detail=(
                f"Shiprocket authentication failed (HTTP {response.status_code})"
            ),
        )

    try:
        data = response.json()
    except ValueError:
        raise HTTPException(
            status_code=502,
            detail="Shiprocket authentication returned invalid JSON"
        )

    token = data.get("token")

    if not token:
        raise HTTPException(
            status_code=502,
            detail="Shiprocket authentication did not return a token"
        )

    return token


def shiprocket_find_existing_order(order_number, token):
    """
    Read-only recovery lookup. Never creates or modifies a Shiprocket order.
    Shiprocket's search parameter matches the seller/channel order ID.
    """
    try:
        response = requests.get(
            "https://apiv2.shiprocket.in/v1/external/orders",
            headers={"Authorization": f"Bearer {token}"},
            params={"search": str(order_number), "per_page": 20},
            timeout=20,
        )
        response.raise_for_status()
        payload = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not verify the existing order in Shiprocket. No new shipment was created.",
        ) from exc

    if not isinstance(payload, dict) or payload.get("success") is False:
        raise HTTPException(
            status_code=502,
            detail="Shiprocket could not confirm the order lookup. No new shipment was created.",
        )

    records = payload.get("data") or []
    if isinstance(records, dict):
        records = [records]
    if not isinstance(records, list):
        records = []

    wanted = str(order_number).strip()
    for record in records:
        if not isinstance(record, dict):
            continue
        references = (
            record.get("channel_order_id"),
            record.get("custom_order_id"),
            record.get("api_order_id"),
        )
        if not any(str(value or "").strip() == wanted for value in references):
            continue

        shipments = record.get("shipments") or []
        if isinstance(shipments, dict):
            shipments = [shipments]
        shipment = next(
            (
                item for item in shipments
                if isinstance(item, dict) and (item.get("id") or item.get("shipment_id"))
            ),
            {},
        )
        awb_data = record.get("awb_data") or {}
        if not isinstance(awb_data, dict):
            awb_data = {}

        shipment_id = shipment.get("id") or shipment.get("shipment_id")
        awb = (
            shipment.get("awb")
            or shipment.get("awb_code")
            or awb_data.get("awb")
            or awb_data.get("awb_code")
        )
        courier = (
            shipment.get("courier")
            or shipment.get("courier_name")
            or awb_data.get("courier_name")
        )
        if isinstance(courier, dict):
            courier = courier.get("name") or courier.get("courier_name")

        shiprocket_order_id = record.get("id") or record.get("order_id")
        tracking_url = (
            awb_data.get("tracking_url")
            or shipment.get("tracking_url")
            or (f"https://shiprocket.co/tracking/{awb}" if awb else None)
        )
        return {
            "shiprocket_order_id": shiprocket_order_id,
            "shipment_id": shipment_id,
            "awb": awb,
            "courier": courier,
            "tracking_url": tracking_url,
            "shiprocket_record": record,
        }

    return None


def shiprocket_create_for_order(o):
    """
    Create exactly one Shiprocket order for an existing Amma Home Foods
    order.

    IMPORTANT:
    - This function is called ONLY by the Admin shipment endpoint.
    - Customer checkout NEVER calls this function automatically.
    - Razorpay verification NEVER calls this function automatically.
    - Shiprocket failure NEVER changes the customer's order.status.
    - Courier/AWB assignment happens separately.
    """

    # ---------------------------------------------------------
    # DUPLICATE PROTECTION
    # ---------------------------------------------------------
    if o.get("shiprocket_order_id") or o.get("shipment_id"):
        return {
            "ok": True,
            "already_created": True,
            "shiprocket_order_id": o.get("shiprocket_order_id"),
            "shipment_id": o.get("shipment_id"),
            "awb": o.get("awb"),
            "courier": o.get("courier"),
            "tracking_url": o.get("tracking_url"),
            "shiprocket_status": o.get(
                "shiprocket_status",
                "created",
            ),
        }

    order_number_value = str(
        o.get("order_number", "")
    ).strip()

    if not order_number_value:
        raise HTTPException(
            status_code=400,
            detail="Order number is missing"
        )

    shipping = o.get("shipping") or {}

    if not isinstance(shipping, dict):
        raise HTTPException(
            status_code=400,
            detail="Invalid shipping address"
        )

    required_shipping_fields = [
        "name",
        "phone",
        "address",
        "city",
        "pincode",
    ]

    missing_shipping = [
        field
        for field in required_shipping_fields
        if not str(shipping.get(field, "")).strip()
    ]

    if missing_shipping:
        raise HTTPException(
            status_code=400,
            detail=(
                "Shipping address is incomplete. Missing: "
                + ", ".join(missing_shipping)
            ),
        )

    # ---------------------------------------------------------
    # ORDER ITEMS
    # ---------------------------------------------------------
    order_items = []

    for item in o.get("items", []):
        try:
            quantity = int(item.get("quantity", 1))
        except Exception:
            quantity = 1

        if quantity < 1:
            quantity = 1

        try:
            selling_price = float(item.get("price", 0))
        except Exception:
            selling_price = 0.0

        order_items.append(
            {
                "name": str(item.get("name", "")).strip(),
                "sku": str(item.get("product_id", "")).strip(),
                "units": quantity,
                "selling_price": selling_price,
            }
        )

    if not order_items:
        raise HTTPException(
            status_code=400,
            detail="Order has no products"
        )

    # ---------------------------------------------------------
    # CUSTOMER NAME
    # ---------------------------------------------------------
    customer_name = str(
        o.get("customer_name")
        or shipping.get("name")
        or "Customer"
    ).strip()

    if not customer_name:
        customer_name = "Customer"

    name_parts = customer_name.split()

    billing_last_name = (
        name_parts[-1]
        if len(name_parts) >= 2
        else "Customer"
    )

    # ---------------------------------------------------------
    # PICKUP LOCATION
    # ---------------------------------------------------------
    pickup_location = str(
        os.getenv(
            "SHIPROCKET_PICKUP_LOCATION",
            ""
        )
    ).strip()

    if not pickup_location:
        raise HTTPException(
            status_code=500,
            detail=(
                "SHIPROCKET_PICKUP_LOCATION is not configured. "
                "Set it to the exact pickup-location name in Shiprocket."
            ),
        )

    # ---------------------------------------------------------
    # PAYMENT METHOD
    # ---------------------------------------------------------
    payment_method = str(
        o.get("payment_method", "cod")
    ).strip().lower()

    shiprocket_payment_method = (
        "COD"
        if payment_method == "cod"
        else "Prepaid"
    )

    # ---------------------------------------------------------
    # ORDER DATE
    # ---------------------------------------------------------
    created_at = o.get("created_at")

    if isinstance(created_at, datetime):
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        order_date = created_at.astimezone(IST).strftime("%Y-%m-%d %H:%M")
    elif created_at:
        try:
            parsed_created_at = datetime.fromisoformat(str(created_at).replace("Z", "+00:00"))
            if parsed_created_at.tzinfo is None:
                parsed_created_at = parsed_created_at.replace(tzinfo=timezone.utc)
            order_date = parsed_created_at.astimezone(IST).strftime("%Y-%m-%d %H:%M")
        except Exception:
            order_date = str(created_at)
    else:
        order_date = datetime.now(IST).strftime("%Y-%m-%d %H:%M")

    # ---------------------------------------------------------
    # SHIPROCKET PAYLOAD
    # ---------------------------------------------------------
    payload = {
        "order_id": order_number_value,
        "order_date": order_date,
        "pickup_location": pickup_location,

        "billing_customer_name": customer_name,
        "billing_last_name": billing_last_name,

        "billing_address": str(
            shipping.get("address", "")
        ).strip(),

        "billing_city": str(
            shipping.get("city", "")
        ).strip(),

        "billing_pincode": str(
            shipping.get("pincode", "")
        ).strip(),

        "billing_state": str(
            shipping.get("state")
            or "Telangana"
        ).strip(),

        "billing_country": "India",

        "billing_email": str(
            o.get("email", "")
        ).strip(),

        "billing_phone": str(
            o.get("phone")
            or shipping.get("phone")
            or ""
        ).strip(),

        "shipping_is_billing": True,

        "order_items": order_items,

        "payment_method": shiprocket_payment_method,

        "sub_total": round(
            float(o.get("subtotal", 0)),
            2
        ),

        # Default package dimensions.
        # These can later be replaced with real package data.
        "length": 10,
        "breadth": 10,
        "height": 10,
        "weight": 1,
    }

    # ---------------------------------------------------------
    # AUTHENTICATE
    # ---------------------------------------------------------
    token = shiprocket_token()

    # ---------------------------------------------------------
    # RECOVER BEFORE CREATE
    # ---------------------------------------------------------
    # A previous request may have reached Shiprocket even if our process
    # failed before saving its response. Search first to avoid duplicates.
    existing = shiprocket_find_existing_order(
        order_number_value,
        token,
    )
    if existing:
        recovered_at = now()
        recovered_update = {
            "shiprocket": existing.get("shiprocket_record"),
            "shiprocket_order_id": existing.get("shiprocket_order_id"),
            "shipment_id": existing.get("shipment_id"),
            "awb": existing.get("awb"),
            "courier": existing.get("courier"),
            "tracking_url": existing.get("tracking_url"),
            "shiprocket_status": (
                "awb_assigned" if existing.get("awb")
                else "ready_to_ship" if existing.get("shipment_id")
                else "order_created"
            ),
            "shiprocket_created_at": o.get("shiprocket_created_at") or recovered_at,
            "shiprocket_error": None,
            "shiprocket_create_lock": False,
            "updated_at": recovered_at,
        }
        db.orders.update_one({"_id": o["_id"]}, {"$set": recovered_update})
        recovered_order = db.orders.find_one({"_id": o["_id"]}) or o
        return {
            "ok": bool(existing.get("shipment_id")),
            "recovered_existing": True,
            "message": (
                "Existing Shiprocket shipment details recovered."
                if existing.get("shipment_id")
                else "Shiprocket order exists, but no shipment ID is available yet. Review it in Shiprocket before taking further action."
            ),
            **{key: recovered_update.get(key) for key in (
                "shiprocket_order_id", "shipment_id", "awb",
                "courier", "tracking_url", "shiprocket_status"
            )},
            "order": clean_doc(recovered_order),
        }

    # ---------------------------------------------------------
    # CREATE SHIPROCKET ORDER
    # ---------------------------------------------------------
    create_url = (
        "https://apiv2.shiprocket.in/v1/external/"
        "orders/create/adhoc"
    )

    try:
        response = requests.post(
            create_url,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )
    except requests.RequestException as exc:
        print(
            "[SHIPROCKET] create network error: "
            f"{type(exc).__name__}: {exc}"
        )

        raise HTTPException(
            status_code=502,
            detail=(
                "Could not connect to Shiprocket order-creation service"
            ),
        )

    print(
        "[SHIPROCKET] create "
        f"status={response.status_code} "
        f"content_type={response.headers.get('content-type', '')} "
        f"order_id={order_number_value} "
        f"pickup_location={pickup_location}"
    )

    if response.status_code >= 400:
        # Safe diagnostic.
        # Authorization token is NOT logged.
        print("[SHIPROCKET] order creation failed; upstream response body redacted")

        raise requests.HTTPError(
            f"Shiprocket order creation failed with HTTP "
            f"{response.status_code}",
            response=response,
        )

    try:
        data = response.json()
    except ValueError:
        raise HTTPException(
            status_code=502,
            detail="Shiprocket returned invalid JSON"
        )

    # ---------------------------------------------------------
    # SHIPROCKET RESPONSE
    # ---------------------------------------------------------
    print("[SHIPROCKET] order creation succeeded; response body redacted")

    # Shiprocket normally returns these values at the top level.
    # The recursive lookup is defensive so minor response nesting changes
    # do not leave the admin screen with empty IDs.
    def find_value(obj, keys):
        if isinstance(obj, dict):
            for key in keys:
                value = obj.get(key)
                if value not in (None, "", 0):
                    return value
            for value in obj.values():
                found = find_value(value, keys)
                if found not in (None, "", 0):
                    return found
        elif isinstance(obj, list):
            for item in obj:
                found = find_value(item, keys)
                if found not in (None, "", 0):
                    return found
        return None

    shiprocket_order_id = find_value(
        data,
        ["order_id", "shiprocket_order_id"],
    )

    shipment_id = find_value(
        data,
        ["shipment_id", "shiprocket_shipment_id"],
    )

    awb = find_value(
        data,
        ["awb_code", "awb", "awb_number"],
    )

    courier = find_value(
        data,
        ["courier_name", "courier", "shipping_courier_name"],
    )

    tracking_url = find_value(
        data,
        ["tracking_url"],
    )

    if not tracking_url and awb:
        tracking_url = (
            f"https://shiprocket.co/tracking/{awb}"
        )

    # If the create response is incomplete, reconcile through Shiprocket's
    # read-only order search using our exact channel order number.
    if not shiprocket_order_id or not shipment_id:
        existing = shiprocket_find_existing_order(
            order_number_value,
            token,
        )
        if existing:
            shiprocket_order_id = shiprocket_order_id or existing.get("shiprocket_order_id")
            shipment_id = shipment_id or existing.get("shipment_id")
            awb = awb or existing.get("awb")
            courier = courier or existing.get("courier")
            tracking_url = tracking_url or existing.get("tracking_url")

    if not shiprocket_order_id:
        print(
            "[SHIPROCKET] create response did not contain "
            "a Shiprocket order ID"
        )

    if not shipment_id:
        print(
            "[SHIPROCKET] create response did not contain "
            "a shipment ID"
        )

    shiprocket_created_at = now()

    # ---------------------------------------------------------
    # DATABASE UPDATE
    # ---------------------------------------------------------
    update = {
        "shiprocket": data,
        "shiprocket_order_id": shiprocket_order_id,
        "shipment_id": shipment_id,
        "awb": awb,
        "courier": courier,
        "tracking_url": tracking_url,

        "shiprocket_status": (
            "awb_assigned" if awb
            else "ready_to_ship" if shipment_id
            else "order_created"
        ),

        "shiprocket_created_at": shiprocket_created_at,
        "shiprocket_error": None,
        "shiprocket_create_lock": False,
        "updated_at": shiprocket_created_at,
    }

    # ---------------------------------------------------------
    # CUSTOMER ORDER STATUS
    # ---------------------------------------------------------
    #
    # Shiprocket failure is NEVER the customer's order status.
    #
    # If shipment creation succeeds and the order was already
    # packed/processing/confirmed, move it to ready_to_ship.
    #
    if (
        shipment_id
        and o.get("status") in {
            "packed",
            "processing",
            "confirmed",
        }
    ):
        update["status"] = "ready_to_ship"

        update["status_history"] = (
            o.get("status_history", [])
            + [
                {
                    "status": "ready_to_ship",
                    "at": shiprocket_created_at,
                    "source": "shiprocket_created",
                }
            ]
        )

    db.orders.update_one(
        {"_id": o["_id"]},
        {"$set": update}
    )

    latest = (
        db.orders.find_one({"_id": o["_id"]})
        or o
    )

    return {
        "ok": bool(shiprocket_order_id and shipment_id),
        "recovered_existing": False,
        "message": (
            "Shiprocket shipment created successfully."
            if shiprocket_order_id and shipment_id
            else "Shiprocket order was accepted, but the shipment ID is missing. The order was saved for safe reconciliation; do not create another shipment."
        ),
        "shiprocket_order_id": shiprocket_order_id,
        "shipment_id": shipment_id,
        "awb": awb,
        "courier": courier,
        "tracking_url": tracking_url,
        "shiprocket_status": update["shiprocket_status"],
        "order_status": latest.get("status"),
        "order": clean_doc(latest),
        "shiprocket_response": data,
    }


def mark_shiprocket_failure(
    oid_obj,
    error_text,
):
    """
    Save Shiprocket failure separately from the customer's order status.
    """
    timestamp = now()

    db.orders.update_one(
        {"_id": oid_obj},
        {
            "$set": {
                "shiprocket_status": "failed",
                "shiprocket_error": str(error_text)[:4000],
                "shiprocket_create_lock": False,
                "shiprocket_last_attempt_at": timestamp,
                "updated_at": timestamp,
            }
        },
    )


@app.post("/api/admin/orders/{oid}/shiprocket")
def shiprocket_create(
    oid: str,
    u=Depends(admin_user),
):
    """
    MANUAL ADMIN ACTION ONLY.

    Customer checkout, Razorpay verification, and Razorpay webhook
    do not create Shiprocket shipments automatically.
    """
    try:
        oid_obj = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid order ID"
        )

    order = db.orders.find_one(
        {"_id": oid_obj}
    )

    if not order:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    # ---------------------------------------------------------
    # DO NOT CREATE SHIPROCKET FOR FAILED/CANCELLED ORDERS
    # ---------------------------------------------------------
    order_status = str(
        order.get("status", "")
    ).lower()

    if order_status in {
        "cancelled",
        "payment_failed",
    }:
        raise HTTPException(
            status_code=400,
            detail=(
                "Cannot create Shiprocket shipment for an "
                f"{order_status.replace('_', ' ')} order"
            )
        )

    # ---------------------------------------------------------
    # ALREADY CREATED
    # ---------------------------------------------------------
    if (
        order.get("shiprocket_order_id")
        or order.get("shipment_id")
    ):
        return {
            "ok": True,
            "already_created": True,
            "message": "Shiprocket shipment already exists",
            "shiprocket_order_id": order.get(
                "shiprocket_order_id"
            ),
            "shipment_id": order.get(
                "shipment_id"
            ),
            "awb": order.get("awb"),
            "courier": order.get("courier"),
            "tracking_url": order.get("tracking_url"),
            "shiprocket_status": order.get(
                "shiprocket_status"
            ),
            "order_status": order.get(
                "status"
            ),
            "order": clean_doc(order),
        }

    # ---------------------------------------------------------
    # ATOMIC ADMIN CREATION LOCK
    # ---------------------------------------------------------
    # A process can crash after setting the lock, leaving the order
    # permanently blocked. Only reclaim a lock whose start timestamp
    # is older than the bounded recovery window. A recent lock remains
    # protected so concurrent Admin clicks cannot create duplicates.
    lock_now = now()
    stale_lock_before = lock_now - timedelta(minutes=10)
    claimed = db.orders.find_one_and_update(
        {
            "_id": oid_obj,

            # Treat missing, null, and empty IDs as not yet created.
            # MongoDB $exists:false alone does not match fields set to null.
            "$and": [
                {
                    "$or": [
                        {"shiprocket_order_id": {"$exists": False}},
                        {"shiprocket_order_id": None},
                        {"shiprocket_order_id": ""},
                    ],
                },
                {
                    "$or": [
                        {"shipment_id": {"$exists": False}},
                        {"shipment_id": None},
                        {"shipment_id": ""},
                    ],
                },
                # Claim if unlocked, or if a timestamped lock is stale.
                # A recent lock remains protected against concurrent creates.
                {
                    "$or": [
                        {"shiprocket_create_lock": {"$ne": True}},
                        {
                            "shiprocket_create_lock": True,
                            "shiprocket_create_started_at": {
                                "$lte": stale_lock_before
                            },
                        },
                    ],
                },
            ],
        },
        {
            "$set": {
                "shiprocket_create_lock": True,
                "shiprocket_create_started_at": lock_now,
            }
        },
        return_document=__import__(
            "pymongo"
        ).ReturnDocument.AFTER,
    )

    if not claimed:
        latest = (
            db.orders.find_one({"_id": oid_obj})
            or order
        )

        if (
            latest.get("shiprocket_order_id")
            or latest.get("shipment_id")
        ):
            return {
                "ok": True,
                "already_created": True,
                "message": "Shiprocket shipment already exists",
                "shiprocket_order_id": latest.get(
                    "shiprocket_order_id"
                ),
                "shipment_id": latest.get(
                    "shipment_id"
                ),
                "awb": latest.get("awb"),
                "courier": latest.get("courier"),
                "tracking_url": latest.get(
                    "tracking_url"
                ),
                "shiprocket_status": latest.get(
                    "shiprocket_status"
                ),
                "order_status": latest.get(
                    "status"
                ),
                "order": clean_doc(latest),
            }

        return {
            "ok": False,
            "in_progress": True,
            "message": (
                "Shiprocket shipment creation is already "
                "in progress for this order."
            ),
        }

    # ---------------------------------------------------------
    # CREATE
    # ---------------------------------------------------------
    try:
        latest = (
            db.orders.find_one({"_id": oid_obj})
            or claimed
        )

        result = shiprocket_create_for_order(
            latest
        )

        return result

    except HTTPException as exc:
        detail = str(
            getattr(exc, "detail", exc)
        )

        mark_shiprocket_failure(
            oid_obj,
            detail,
        )

        # Keep the real HTTP status for local validation/config
        # errors, but convert external Shiprocket failures to 502.
        raise HTTPException(
            status_code=(
                exc.status_code
                if exc.status_code >= 500
                else exc.status_code
            ),
            detail=detail,
        )

    except requests.HTTPError as exc:
        response = getattr(
            exc,
            "response",
            None,
        )

        upstream_status = (
            response.status_code
            if response is not None
            else None
        )

        detail = (
            f"Shiprocket request failed (HTTP {upstream_status})"
            if upstream_status
            else f"Shiprocket request failed ({type(exc).__name__})"
        )

        mark_shiprocket_failure(
            oid_obj,
            detail,
        )

        raise HTTPException(
            status_code=502,
            detail=detail,
        )

    except Exception as exc:
        detail = (
            f"{type(exc).__name__}: {exc}"
        )

        print(
            "[SHIPROCKET] unexpected create error: "
            f"{detail}"
        )

        mark_shiprocket_failure(
            oid_obj,
            detail,
        )

        raise HTTPException(
            status_code=502,
            detail=(
                "Shiprocket shipment creation failed: "
                + detail
            ),
        )


# =========================================================
# SHIPROCKET - RECONCILE EXISTING ORDER / SHIPMENT
# =========================================================

@app.post("/api/admin/orders/{oid}/shiprocket/reconcile")
def shiprocket_reconcile(
    oid: str,
    u=Depends(admin_user),
):
    try:
        oid_obj = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(400, "Invalid order ID")

    order = db.orders.find_one({"_id": oid_obj})
    if not order:
        raise HTTPException(404, "Order not found")

    order_number_value = str(order.get("order_number") or "").strip()
    if not order_number_value:
        raise HTTPException(400, "Order number is missing")

    token = shiprocket_token()
    existing = shiprocket_find_existing_order(order_number_value, token)
    if not existing:
        return {
            "ok": False,
            "found": False,
            "message": "No matching order was found in Shiprocket. No new shipment was created.",
            "order": clean_doc(order),
        }

    stamp = now()
    shipment_id = existing.get("shipment_id")
    awb = existing.get("awb")
    update = {
        "shiprocket": existing.get("shiprocket_record"),
        "shiprocket_order_id": existing.get("shiprocket_order_id"),
        "shipment_id": shipment_id,
        "awb": awb,
        "courier": existing.get("courier"),
        "tracking_url": existing.get("tracking_url"),
        "shiprocket_status": (
            "awb_assigned" if awb
            else "ready_to_ship" if shipment_id
            else "order_created"
        ),
        "shiprocket_created_at": order.get("shiprocket_created_at") or stamp,
        "shiprocket_error": None,
        "shiprocket_create_lock": False,
        "updated_at": stamp,
    }
    db.orders.update_one({"_id": oid_obj}, {"$set": update})
    latest = db.orders.find_one({"_id": oid_obj}) or order

    return {
        "ok": bool(shipment_id),
        "found": True,
        "message": (
            "Existing Shiprocket shipment recovered. AWB assignment is now available."
            if shipment_id
            else "Shiprocket order found, but it has no shipment ID. Check the order in Shiprocket; no new shipment was created."
        ),
        "order": clean_doc(latest),
    }


# =========================================================
# SHIPROCKET - ASSIGN COURIER / AWB
# =========================================================

class ShiprocketAssignIn(BaseModel):
    courier_id: Optional[int] = None


@app.post("/api/admin/orders/{oid}/shiprocket/assign")
def shiprocket_assign(
    oid: str,
    x: ShiprocketAssignIn,
    u=Depends(admin_user)
):
    try:
        order_id = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(400, "Invalid order ID")

    o = db.orders.find_one({"_id": order_id})

    if not o:
        raise HTTPException(404, "Order not found")

    shipment_id = o.get("shipment_id")

    if not shipment_id:
        raise HTTPException(
            400,
            "Shiprocket shipment has not been created yet"
        )

    try:
        tok = shiprocket_token()

        payload = {
            "shipment_id": int(shipment_id)
        }

        # If admin selected a specific courier,
        # send the courier ID to Shiprocket.
        if x.courier_id is not None:
            payload["courier_id"] = int(x.courier_id)

        rr = requests.post(
            "https://apiv2.shiprocket.in/v1/external/courier/assign/awb",
            headers={
                "Authorization": f"Bearer {tok}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )

        rr.raise_for_status()

        data = rr.json()

        # Shiprocket may return the AWB in different places.
        awb = (
            data.get("awb_code")
            or data.get("awb")
            or data.get("response", {}).get("data", {}).get("awb_code")
        )

        courier = (
            data.get("courier_name")
            or data.get("courier")
            or data.get("response", {}).get("data", {}).get("courier_name")
        )

        tracking_url = (
            data.get("tracking_url")
            or (
                f"https://shiprocket.co/tracking/{awb}"
                if awb
                else None
            )
        )

        update = {
            "shiprocket_assign_response": data,
            "updated_at": now(),
        }

        if awb:
            update["awb"] = awb

        if courier:
            update["courier"] = courier

        if tracking_url:
            update["tracking_url"] = tracking_url

        update["shiprocket_status"] = "awb_assigned"

        db.orders.update_one(
            {"_id": order_id},
            {
                "$set": update,
                "$push": {
                    "status_history": {
                        "status": "awb_assigned",
                        "at": now(),
                        "source": "shiprocket_assign",
                    }
                },
            },
        )

        latest = db.orders.find_one(
            {"_id": order_id}
        )

        # Notify customer if AWB was actually assigned.
        if awb:
            send_email(
                latest,
                "shipment_awb_assigned"
            )

            send_order_status_whatsapp(
                latest,
                "shipped"
            )

        return {
            "ok": True,
            "awb": awb,
            "courier": courier,
            "tracking_url": tracking_url,
            "shipment_id": shipment_id,
            "shiprocket_status": "awb_assigned",
            "order": clean_doc(latest),
            "shiprocket_response": data,
        }

    except requests.HTTPError as e:
        status_code = getattr(e.response, "status_code", None)
        raise HTTPException(
            502,
            "Shiprocket AWB assignment failed"
            + (f" (HTTP {status_code})" if status_code else ""),
        )

    except Exception as e:
        raise HTTPException(
            502,
            f"Shiprocket AWB assignment error ({type(e).__name__})"
        )


@app.post("/api/admin/orders/{oid}/shiprocket/refresh")
def shiprocket_refresh(
    oid: str,
    u=Depends(admin_user)
):
    try:
        oid_obj = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(400, "Invalid order ID")

    o = db.orders.find_one({"_id": oid_obj})
    if not o:
        raise HTTPException(404, "Order not found")

    awb = str(o.get("awb") or o.get("awb_code") or "").strip()
    if not awb:
        return {
            "ok": True,
            "message": "No AWB assigned yet",
            "order": clean_doc(o),
        }

    try:
        tok = shiprocket_token()
        rr = requests.get(
            f"https://apiv2.shiprocket.in/v1/external/courier/track/awb/{awb}",
            headers={"Authorization": f"Bearer {tok}"},
            timeout=20,
        )
        rr.raise_for_status()
        data = rr.json()

        tracking_data = data.get("tracking_data") if isinstance(data, dict) else {}
        if not isinstance(tracking_data, dict):
            tracking_data = {}
        shipment_tracks = tracking_data.get("shipment_track") or data.get("shipment_track") or []
        current_track = shipment_tracks[0] if isinstance(shipment_tracks, list) and shipment_tracks and isinstance(shipment_tracks[0], dict) else {}
        raw_status = (
            current_track.get("current_status")
            or current_track.get("shipment_status")
            or current_track.get("status")
            or tracking_data.get("track_status")
            or data.get("current_status")
            or ""
        )
        raw_status_text = str(raw_status).strip()
        status_key = raw_status_text.lower().replace("-", "_").replace(" ", "_")
        status_map = {
            "pickup_generated": "ready_to_ship",
            "pickup_scheduled": "ready_to_ship",
            "pickup_queued": "ready_to_ship",
            "ready_to_ship": "ready_to_ship",
            "picked_up": "shipped",
            "pickup_done": "shipped",
            "shipped": "shipped",
            "in_transit": "in_transit",
            "reached_destination": "in_transit",
            "out_for_delivery": "out_for_delivery",
            "delivered": "delivered",
            "cancelled": "cancelled",
            "canceled": "cancelled",
            "rto_delivered": "returned",
            "return_to_origin_delivered": "returned",
        }
        mapped_status = status_map.get(status_key, status_key)

        raw_activities = (
            tracking_data.get("shipment_track_activities")
            or tracking_data.get("activities")
            or data.get("shipment_track_activities")
            or []
        )
        if not isinstance(raw_activities, list):
            raw_activities = []

        normalized_activities = []
        for activity in raw_activities[:50]:
            if not isinstance(activity, dict):
                continue
            activity_status = str(activity.get("status") or activity.get("activity") or "").strip()
            activity_date = activity.get("date") or activity.get("activity_date") or activity.get("created_at")
            location = str(activity.get("location") or activity.get("location_name") or "").strip()
            normalized_activities.append({
                "activity": activity_status or "Shipment update",
                "status": activity_status,
                "location": location[:200],
                "date": str(activity_date or ""),
            })

        existing_history = o.get("tracking_history") if isinstance(o.get("tracking_history"), list) else []
        history = list(existing_history)
        known = {
            (str(item.get("status") or item.get("activity") or ""), str(item.get("date") or item.get("at") or ""), str(item.get("location") or ""))
            for item in history if isinstance(item, dict)
        }
        for activity in normalized_activities:
            key = (activity["status"], activity["date"], activity["location"])
            if key not in known:
                history.append(activity)
                known.add(key)
        history = history[-100:]

        current_location = (
            current_track.get("current_location")
            or current_track.get("location")
            or tracking_data.get("current_location")
            or ""
        )
        estimated_delivery = (
            current_track.get("etd")
            or current_track.get("estimated_delivery")
            or tracking_data.get("etd")
            or ""
        )
        courier_name = (
            current_track.get("courier_name")
            or current_track.get("courier")
            or o.get("courier")
            or o.get("courier_name")
        )
        latest_activity_date = normalized_activities[0].get("date") if normalized_activities else None
        stamp = now()
        set_values = {
            "shiprocket_tracking": data,
            "tracking_history": history,
            "last_tracking_update": latest_activity_date or stamp,
            "updated_at": stamp,
        }
        if raw_status_text:
            set_values["shiprocket_raw_status"] = raw_status_text[:120]
            set_values["shiprocket_status"] = mapped_status
            if mapped_status in STATUS:
                set_values["status"] = mapped_status
        if current_location:
            set_values["current_location"] = str(current_location)[:200]
        if estimated_delivery:
            set_values["estimated_delivery"] = str(estimated_delivery)[:100]
        if courier_name:
            set_values["courier"] = str(courier_name)[:120]
        set_values["awb"] = awb
        set_values["awb_code"] = awb

        update_doc = {"$set": set_values}
        if mapped_status in STATUS and mapped_status != str(o.get("status") or ""):
            update_doc["$push"] = {
                "status_history": {
                    "status": mapped_status,
                    "at": stamp,
                    "source": "shiprocket_tracking_refresh",
                }
            }
        db.orders.update_one({"_id": o["_id"]}, update_doc)
        latest = db.orders.find_one({"_id": o["_id"]})
        return {
            "ok": True,
            "shiprocket_tracking": data,
            "order": clean_doc(latest),
        }

    except requests.HTTPError as exc:
        code = getattr(exc.response, "status_code", None)
        raise HTTPException(502, f"Shiprocket tracking request failed{f' (HTTP {code})' if code else ''}")
    except requests.RequestException:
        raise HTTPException(502, "Could not connect to Shiprocket tracking service")
    except Exception as exc:
        print("[SHIPROCKET] tracking refresh failed:", type(exc).__name__)
        raise HTTPException(502, "Shiprocket tracking refresh failed")


@app.post("/api/admin/orders/{oid}/shiprocket/cancel")
def shiprocket_cancel(
    oid: str,
    u=Depends(admin_user)
):
    try:
        oid_obj = __import__("bson").ObjectId(oid)
    except Exception:
        raise HTTPException(
            400,
            "Invalid order ID"
        )

    o = db.orders.find_one(
        {"_id": oid_obj}
    )

    if not o:
        raise HTTPException(
            404,
            "Order not found"
        )

    shipment_id = o.get("shipment_id")

    if not shipment_id:
        raise HTTPException(
            400,
            "No Shiprocket shipment"
        )

    try:
        tok = shiprocket_token()

        rr = requests.post(
            "https://apiv2.shiprocket.in/v1/external/orders/cancel/shipment",
            headers={
                "Authorization": f"Bearer {tok}",
                "Content-Type": "application/json",
            },
            json={
                "ids": [shipment_id]
            },
            timeout=20,
        )

        rr.raise_for_status()

        data = rr.json()

        db.orders.update_one(
            {"_id": o["_id"]},
            {
                "$set": {
                    "shiprocket_status": "cancelled",
                    "status": "cancelled",
                    "updated_at": now(),
                },
                "$push": {
                    "status_history": {
                        "status": "cancelled",
                        "at": now(),
                        "source": "shiprocket",
                    }
                },
            }
        )

        return data

    except Exception as e:
        raise HTTPException(
            502,
            f"Shiprocket cancel error: {e}"
        )


# ---------- SHIPROCKET WEBHOOK ----------

@app.post("/api/webhooks/shiprocket")
@app.post("/api/webhooks/tracking")
async def shiprocket_webhook(
    request: Request,
    x_shiprocket_token: Optional[str] = Header(None),
    x_api_key: Optional[str] = Header(None),
):
    expected = os.getenv("SHIPROCKET_WEBHOOK_TOKEN", "").strip()

    if not expected:
        raise HTTPException(
            503,
            "Shiprocket webhook authentication is not configured"
        )

    received = (x_api_key or x_shiprocket_token or "").strip()

    if not hmac.compare_digest(received, expected):
        raise HTTPException(
            401,
            "Invalid webhook token"
        )

    try:
        data = await request.json()
    except Exception:
        raise HTTPException(
            400,
            "Invalid Shiprocket webhook JSON"
        )

    # Shiprocket payloads can expose identifiers
    # under different fields, so try all useful ones.
    order_no = (
        data.get("order_id")
        or data.get("order_number")
        or data.get("channel_order_id")
    )

    shipment_id = (
        data.get("shipment_id")
        or data.get("shiprocket_shipment_id")
    )

    awb = (
        data.get("awb")
        or data.get("awb_code")
        or data.get("awb_number")
    )

    status_raw = (
        data.get("current_status")
        or data.get("status")
        or data.get("shipment_status")
        or ""
    )

    status = str(
        status_raw
    ).strip().lower().replace(
        " ",
        "_"
    )

    # Normalize common Shiprocket statuses.
    mapping = {
        "new": "pending",
        "invoiced": "ready_to_ship",
        "ready_to_ship": "ready_to_ship",
        "pickup_scheduled": "ready_to_ship",
        "pickup_generated": "ready_to_ship",
        "pickup_queued": "ready_to_ship",
        "picked_up": "shipped",
        "shipped": "shipped",
        "in_transit": "in_transit",
        "out_for_delivery": "out_for_delivery",
        "delivered": "delivered",
        "cancelled": "cancelled",
        "canceled": "cancelled",
        "rto_delivered": "returned",
    }

    status = mapping.get(
        status,
        status
    )

    # Find MongoDB order.
    o = None

    if order_no:
        o = db.orders.find_one(
            {
                "$or": [
                    {"order_number": order_no},
                    {"shiprocket_order_id": order_no},
                ]
            }
        )

    if not o and shipment_id:
        o = db.orders.find_one(
            {
                "shipment_id": shipment_id
            }
        )

    if not o and awb:
        o = db.orders.find_one(
            {
                "awb": awb
            }
        )

    if not o:
        # Do not fail Shiprocket webhook delivery
        # just because an order could not be matched.
        return {
            "ok": True,
            "matched": False,
        }

    courier = (
        data.get("courier_name")
        or data.get("courier")
        or o.get("courier")
    )

    tracking_url = (
        data.get("tracking_url")
        or o.get("tracking_url")
    )

    if not tracking_url and awb:
        tracking_url = (
            f"https://shiprocket.co/tracking/{awb}"
        )

    set_data = {
        "updated_at": now(),
    }

    if shipment_id:
        set_data["shipment_id"] = shipment_id

    if awb:
        set_data["awb"] = awb

    if courier:
        set_data["courier"] = courier

    if tracking_url:
        set_data["tracking_url"] = tracking_url

    if status:
        set_data["shiprocket_status"] = status

        if status in STATUS:
            set_data["status"] = status

    # Store the complete webhook payload.
    set_data["shiprocket_last_webhook"] = data

    history_entry = {
        "status": status or "updated",
        "at": now(),
        "source": "shiprocket_webhook",
    }

    # Prevent duplicate status-history entries.
    duplicate_history = False

    if status:
        last_history = (
            o.get("status_history") or []
        )

        if last_history:
            last = last_history[-1]

            if (
                last.get("status") == status
                and last.get("source") == "shiprocket_webhook"
            ):
                duplicate_history = True

    update_operation = {
        "$set": set_data
    }

    if not duplicate_history:
        update_operation["$push"] = {
            "status_history": history_entry
        }

    db.orders.update_one(
        {"_id": o["_id"]},
        update_operation
    )

    # Reload the latest order.
    o = db.orders.find_one(
        {"_id": o["_id"]}
    )

    # Notify customer after a meaningful shipment update.
    if status:
        try:
            send_email(
                o,
                f"shipment_{status}"
            )
        except Exception:
            pass

        try:
            send_order_status_whatsapp(o, status)
        except Exception:
            pass

    return {
        "ok": True,
        "matched": True,
        "order_id": str(o["_id"]),
        "order_number": o.get("order_number"),
        "status": status,
        "awb": o.get("awb"),
        "courier": o.get("courier"),
        "tracking_url": o.get("tracking_url"),
    }
# ---------- CONTACT / INVOICE ----------
@app.post("/api/contact")
def contact(x:ContactIn):
    name = x.name.strip()
    email = str(x.email).strip().lower()
    phone = str(x.phone or "").strip()
    message = x.message.strip()
    if len(name) < 2:
        raise HTTPException(400, "Please enter a valid name")
    if not message:
        raise HTTPException(400, "Please enter your message")
    if phone and not re.fullmatch(r"[6-9]\d{9}", re.sub(r"\D", "", phone)):
        raise HTTPException(400, "Please enter a valid 10-digit Indian mobile number")
    d = {"name": name, "email": email, "phone": phone, "message": message, "created_at": now()}
    result = db.contacts.insert_one(d)
    try:
        admin_body = f"New website contact message received.\n\nName: {name}\nEmail: {email}\nPhone: {phone or 'Not provided'}\n\nMessage:\n{message}"
        send_notification_email(BRAND_EMAIL, f"Amma Home Foods — New Contact Message from {name}", "New contact message", admin_body, purpose="support")
        send_account_whatsapp(BRAND_PHONES.split("|")[0].strip(), f"AMMA HOME FOODS\n\nNEW CONTACT MESSAGE\n\nName: {name}\nEmail: {email}\nPhone: {phone or 'Not provided'}\n\nMessage:\n{message}")
        send_notification_email(email, "Amma Home Foods — Message Received", "Message sent successfully", f"Hello {name},\n\nThank you for contacting Amma Home Foods. We have received your message successfully and our team will get back to you soon.", purpose="support")
    except Exception as exc:
        print("CONTACT NOTIFICATION ERROR:", type(exc).__name__)
    return {"ok": True, "message": "Message sent successfully.", "id": str(result.inserted_id)}
@app.get("/api/admin/contacts")
def admin_contacts(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.contacts.find({}).sort("created_at",DESCENDING)]
@app.get("/api/orders/{oid}/invoice")
def invoice(oid:str,u=Depends(auth)):
    try:o=db.orders.find_one({"_id":__import__("bson").ObjectId(oid),"user_id":u["_id"]})
    except:o=None
    if not o: raise HTTPException(404,"Order not found")
    data=invoice_pdf(o); return StreamingResponse(io.BytesIO(data),media_type="application/pdf",headers={"Content-Disposition":f"attachment; filename={o['order_number']}.pdf"})
@app.get("/api/admin/orders/{oid}/invoice")
def admin_invoice(oid:str,u=Depends(admin_user)):
    try:o=db.orders.find_one({"_id":__import__("bson").ObjectId(oid)})
    except:o=None
    if not o: raise HTTPException(404,"Order not found")
    return StreamingResponse(io.BytesIO(invoice_pdf(o)),media_type="application/pdf",headers={"Content-Disposition":f"attachment; filename={o['order_number']}.pdf"})
def razorpay_cleanup_loop():
    while True:
        try:
            if db is not None:
                expire_abandoned_razorpay_orders()
        except Exception as e:
            print("Razorpay cleanup error:", e)

        time.sleep(300)  # 5 minutes
@app.on_event("startup")
def startup():
    if db is None:
        return
    db.users.create_index([("email",ASCENDING)],unique=True)
    db.products.create_index([("category",ASCENDING),("is_active",ASCENDING)])
    db.orders.create_index([("order_number",ASCENDING)],unique=True)
    db.orders.create_index([("user_id",ASCENDING),("created_at",DESCENDING)])
    db.orders.create_index([("status",ASCENDING),("created_at",DESCENDING)])
    db.orders.create_index([("payment_status",ASCENDING),("created_at",DESCENDING)])
    db.orders.create_index([("awb",ASCENDING)])
    db.notification_jobs.create_index([("status",ASCENDING),("next_attempt_at",ASCENDING)])
    db.notification_jobs.create_index([("dedupe_key",ASCENDING)], unique=True, sparse=True)
    db.whatsapp_inbound_messages.create_index([("message_id", ASCENDING)], unique=True, sparse=True)
    db.whatsapp_inbound_messages.create_index([("status", ASCENDING), ("received_at", DESCENDING)])
    db.whatsapp_messages.create_index([("phone", ASCENDING), ("created_at", DESCENDING)])
    db.whatsapp_messages.create_index([("provider_message_id", ASCENDING)], unique=True, sparse=True)
    db.whatsapp_sessions.create_index([("phone", ASCENDING)], unique=True)
    db.event_orders.create_index([("event_number", ASCENDING)], unique=True, sparse=True)
    db.event_orders.create_index([("status", ASCENDING), ("event_date", ASCENDING)])
    db.orders.create_index([("whatsapp_checkout_id", ASCENDING)], unique=True, sparse=True)
    db.security_events.create_index([("created_at",DESCENDING)])
    db.security_alert_dedup.create_index([("sent_at",DESCENDING)])
    db.rate_limits.create_index([("reset_at",ASCENDING)], expireAfterSeconds=3600)
    db.sessions.create_index([("token_hash", ASCENDING)], unique=True)
    db.sessions.create_index([("expires_at", ASCENDING)], expireAfterSeconds=0)
    db.admin_auth_challenges.create_index([("expires_at", ASCENDING)], expireAfterSeconds=0)
    db.campaign_email_schedules.create_index([("campaign_id", ASCENDING)], unique=True)
    db.campaign_email_schedules.create_index([("status", ASCENDING), ("scheduled_at", ASCENDING)])
    db.campaign_broadcast_schedules.create_index([("status", ASCENDING), ("scheduled_at", ASCENDING)])
    db.marketing_message_jobs.create_index([("status", ASCENDING), ("scheduled_at", ASCENDING)])
    db.marketing_delivery_logs.create_index([("job_id", ASCENDING), ("customer_id", ASCENDING), ("channel", ASCENDING)])
    db.campaign_email_deliveries.create_index(
    [("campaign_id", ASCENDING), ("recipient_email", ASCENDING)], unique=True,)
    db.campaign_email_deliveries.create_index([("status", ASCENDING), ("updated_at", ASCENDING)])
    threading.Thread(target=marketing_email_scheduler_loop, daemon=True).start()
    campaign_seed()
    ae=os.getenv("ADMIN_EMAIL","").lower(); ap=os.getenv("ADMIN_PASSWORD","")
    if ae and ap and not db.users.find_one({"email":ae}):
        db.users.insert_one({"name":"Amma Home Foods Admin","email":ae,"phone":"","password_hash":pwd.hash(ap),"role":"admin","created_at":now(),"last_login":None})
    threading.Thread(target=razorpay_cleanup_loop, daemon=True).start()
    threading.Thread(target=notification_worker_loop, daemon=True).start()
app.mount("/uploads", __import__("fastapi").applications.FastAPI().router) if False else None
# Static files are mounted below after app construction.
from fastapi.staticfiles import StaticFiles
# Legacy local uploads remain available for old files.
# New product images are stored in Cloudinary.
if UPLOAD_DIR.exists():
    app.mount("/uploads",StaticFiles(directory=str(UPLOAD_DIR)),name="uploads")



# ---------- ADVANCED MARKETING / CAMPAIGNS ----------
class CampaignIn(BaseModel):
    name:str
    event:str=""
    event_slug:str="festival"
    start_at:Optional[str]=None
    end_at:Optional[str]=None
    priority:int=50
    approval_status:str="draft"
    announcement:str=""
    eyebrow:str=""
    hero_title:str=""
    hero_subtitle:str=""
    offer_text:str=""
    hero_image:str=""
    cta_text:str="Shop Festival Specials"
    cta_link:str="/pickles"
    featured_category:str=""
    show_countdown:bool=True
    show_announcement:bool=True
    show_offer:bool=True
    show_festive_effects:bool=True
    theme:str="festival"
    sections:list[str]=["announcement","hero","countdown","offer","products","contact"]

class CampaignEventIn(BaseModel):
    type:str

class CouponIn(BaseModel):
    code:str
    discount_type:str="percent"
    discount_value:float
    min_subtotal:float=0
    max_discount:Optional[float]=None
    max_uses:int=1
    active:bool=True
    starts_at:Optional[str]=None
    ends_at:Optional[str]=None

class AICampaignIn(BaseModel):
    event:str
    offer:str=""
    products:str=""
    tone:str="premium, warm, festive"

class CampaignEmailScheduleIn(BaseModel):
    scheduled_at: str

class BroadcastIn(BaseModel):
    campaign_id:str
    channel:str

class AndroidPushRegistrationIn(BaseModel):
    token: str = Field(min_length=20, max_length=4096)
    order_updates_opt_in: bool = False
    marketing_opt_in: bool = False


class AndroidPushTokenIn(BaseModel):
    token: str = Field(min_length=20, max_length=4096)


class BroadcastScheduleIn(BaseModel):
    campaign_id: str
    channel: str
    scheduled_at: str


class CustomMarketingMessageIn(BaseModel):
    customer_ids: list[str] = Field(min_length=1, max_length=2000)
    channel: Literal["whatsapp", "email", "both", "android_push"]
    subject: str = Field(default="Amma Home Foods update", max_length=180)
    message: str = Field(min_length=1, max_length=5000)
    image_url: Optional[str] = Field(default=None, max_length=2048)
    cta_text: str = Field(default="Shop Amma Home Foods", max_length=80)
    cta_link: str = Field(default="https://www.ammahomepickles.in", max_length=2048)
    campaign_id: Optional[str] = None
    scheduled_at: Optional[str] = None
    message_overrides: dict[str, str] = Field(default_factory=dict)


class CustomMarketingRescheduleIn(BaseModel):
    scheduled_at: str

FESTIVALS_2026=[
 {"name":"Vinayaka Chavithi 2026","event":"Vinayaka Chavithi","event_slug":"ganesh","date":"2026-09-14","start":"2026-09-07T00:00:00+05:30","end":"2026-09-14T23:59:59+05:30","priority":80,"category":"Pindi Vantalu","theme":"ganesh"},
 {"name":"Saddula Bathukamma 2026","event":"Saddula Bathukamma","event_slug":"bathukamma","date":"2026-10-18","start":"2026-10-11T00:00:00+05:30","end":"2026-10-18T23:59:59+05:30","priority":90,"category":"Pindi Vantalu","theme":"bathukamma"},
 {"name":"Vijaya Dasami 2026","event":"Vijaya Dasami / Dasara","event_slug":"dasara","date":"2026-10-20","start":"2026-10-13T00:00:00+05:30","end":"2026-10-20T23:59:59+05:30","priority":100,"category":"Pickles","theme":"dasara"},
 {"name":"Deepavali 2026","event":"Deepavali / Diwali","event_slug":"diwali","date":"2026-11-08","start":"2026-11-01T00:00:00+05:30","end":"2026-11-08T23:59:59+05:30","priority":100,"category":"Pindi Vantalu","theme":"diwali"},
 {"name":"Kartika Purnima 2026","event":"Kartika Purnima","event_slug":"kartika","date":"2026-11-23","start":"2026-11-16T00:00:00+05:30","end":"2026-11-23T23:59:59+05:30","priority":80,"category":"Pickles","theme":"kartika"},
 {"name":"Christmas 2026","event":"Christmas","event_slug":"christmas","date":"2026-12-25","start":"2026-12-17T00:00:00+05:30","end":"2026-12-25T23:59:59+05:30","priority":100,"category":"Pindi Vantalu","theme":"christmas"},
]

def campaign_seed():
    for f in FESTIVALS_2026:
        if not db.campaigns.find_one({"event_slug":f["event_slug"],"start_at":f["start"]}):
            db.campaigns.insert_one({
                **f,"start_at":f["start"],"end_at":f["end"],"approval_status":"approved",
                "announcement":f"Celebrate {f['event']} with Amma Home Foods",
                "eyebrow":f["event"].upper(),
                "hero_title":f"{f['event']} Specials",
                "hero_subtitle":"Authentic homemade flavours, made for your celebrations.",
                "offer_text":"Festive specials available for a limited time",
                "cta_text":"Shop Festival Specials","cta_link":"/"+("pindi-vantalu" if f["category"]=="Pindi Vantalu" else "pickles"),
                "featured_category":f["category"],"show_countdown":True,"show_announcement":True,
                "theme":f["theme"],"sections":["announcement","hero","countdown","offer","products","contact"],
                "created_at":now(),"updated_at":now()
            })
    db.campaigns.create_index([("approval_status",ASCENDING),("start_at",ASCENDING),("end_at",ASCENDING),("priority",DESCENDING)])
    db.campaign_events.create_index([("campaign_id",ASCENDING),("type",ASCENDING)])
    db.coupons.create_index([("code",ASCENDING)],unique=True)

@app.get("/api/campaigns/active")
def active_campaign():
    current = now()
    candidates = list(db.campaigns.find({"approval_status": "approved"}))
    eligible = []
    upcoming = []
    for campaign in candidates:
        start = parse_offer_datetime(campaign.get("start_at"))
        end = parse_offer_datetime(campaign.get("end_at"))
        if end and end < current:
            continue
        if start and start > current:
            upcoming.append((start, -int(campaign.get("priority", 0) or 0), campaign))
        else:
            eligible.append(campaign)
    # Prefer a live campaign by priority; otherwise show the next scheduled campaign
    # so customers see its countdown before the offer starts.
    if eligible:
        eligible.sort(key=lambda c: (-int(c.get("priority", 0) or 0), parse_offer_datetime(c.get("start_at")) or datetime.min.replace(tzinfo=timezone.utc)))
        return clean_doc(eligible[0])
    if upcoming:
        upcoming.sort(key=lambda row: (row[0], row[1]))
        return clean_doc(upcoming[0][2])
    return None


@app.get("/api/campaigns/{campaign_id}/public")
def public_campaign_detail(campaign_id: str):
    """Return only approved, non-expired campaign creative for an app notification deep link."""
    from bson import ObjectId
    try:
        campaign_oid = ObjectId(campaign_id)
    except Exception:
        raise HTTPException(404, "Campaign not found")
    campaign = db.campaigns.find_one({
        "_id": campaign_oid,
        "approval_status": "approved",
    })
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign_end = parse_offer_datetime(campaign.get("end_at"))
    if campaign_end and campaign_end < now():
        raise HTTPException(404, "This offer has ended")
    allowed_fields = (
        "_id", "name", "event", "announcement", "eyebrow", "hero_title",
        "hero_subtitle", "offer_text", "hero_image", "cta_text", "cta_link",
        "featured_category", "start_at", "end_at", "theme", "sections",
        "show_countdown", "show_announcement", "show_offer",
    )
    return clean_doc({key: campaign.get(key) for key in allowed_fields if key in campaign})


@app.get("/api/admin/campaigns")
def admin_campaigns(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.campaigns.find({}).sort([("start_at",ASCENDING),("priority",DESCENDING)])]

@app.post("/api/admin/campaigns")
def admin_campaign_create(x:CampaignIn,u=Depends(admin_user)):
    d=x.model_dump(); d["created_at"]=now(); d["updated_at"]=now()
    if d["approval_status"]=="approved": d["approved_at"]=now(); d["approved_by"]=u["_id"]
    r=db.campaigns.insert_one(d); d["_id"]=r.inserted_id; return clean_doc(d)

@app.put("/api/admin/campaigns/{cid}")
def admin_campaign_update(cid:str,x:CampaignIn,u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv=ObjectId(cid)
    except: raise HTTPException(400,"Invalid campaign")
    d=x.model_dump(); d["updated_at"]=now()
    if d["approval_status"]=="approved": d["approved_at"]=now(); d["approved_by"]=u["_id"]
    r=db.campaigns.find_one_and_update({"_id":oidv},{"$set":d},return_document=__import__("pymongo").ReturnDocument.AFTER)
    if not r: raise HTTPException(404,"Campaign not found")
    return clean_doc(r)

@app.post("/api/admin/campaigns/{cid}/approve")
def admin_campaign_approve(cid:str,u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv=ObjectId(cid)
    except: raise HTTPException(400,"Invalid campaign")
    r=db.campaigns.find_one_and_update({"_id":oidv},{"$set":{"approval_status":"approved","approved_at":now(),"approved_by":u["_id"],"updated_at":now()}},return_document=__import__("pymongo").ReturnDocument.AFTER)
    if not r: raise HTTPException(404,"Campaign not found")
    return clean_doc(r)

@app.delete("/api/admin/campaigns/{cid}")
def admin_campaign_delete(cid:str,u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv=ObjectId(cid)
    except: raise HTTPException(400,"Invalid campaign")
    r=db.campaigns.delete_one({"_id":oidv})
    if not r.deleted_count: raise HTTPException(404,"Campaign not found")
    return {"ok":True}

@app.post("/api/campaigns/{cid}/event")
def campaign_event(cid:str,x:CampaignEventIn):
    allowed={"view","cta_click","contact_click","product_click"}
    if x.type not in allowed: raise HTTPException(400,"Invalid event")
    db.campaign_events.insert_one({"campaign_id":cid,"type":x.type,"created_at":now()})
    return {"ok":True}

@app.get("/api/admin/campaign-analytics")
def campaign_analytics(u=Depends(admin_user)):
    pipeline=[{"$group":{"_id":{"campaign_id":"$campaign_id","type":"$type"},"count":{"$sum":1}}}]
    out={}
    for x in db.campaign_events.aggregate(pipeline):
        cid=x["_id"]["campaign_id"]; typ=x["_id"]["type"]; out.setdefault(cid,{"_id":cid})[{"view":"views","cta_click":"cta_clicks","contact_click":"contact_clicks","product_click":"product_clicks"}.get(typ,typ)]=x["count"]
    return list(out.values())

@app.post("/api/admin/campaigns/media")
async def campaign_media(file:UploadFile=File(...),u=Depends(admin_user)):
    if not file.content_type or not file.content_type.startswith("image/"): raise HTTPException(400,"Image files only")
    data=await file.read()
    if len(data)>8*1024*1024: raise HTTPException(413,"Image must be 8MB or smaller")
    try:
        result=cloudinary.uploader.upload(data,folder="amma-home-foods/campaigns",resource_type="image")
        return {"ok":True,"url":result.get("secure_url"),"public_id":result.get("public_id")}
    except Exception as e:
        raise HTTPException(503,f"Campaign media upload failed: {e}")

@app.post("/api/admin/marketing/ai-generate")
def ai_generate(x:AICampaignIn,u=Depends(admin_user)):
    key=os.getenv("AI_API_KEY","").strip()
    if not key: raise HTTPException(503,"AI is not configured. Add AI_API_KEY, AI_BASE_URL and AI_MODEL to backend/.env.")
    base=os.getenv("AI_BASE_URL","https://api.openai.com/v1").rstrip("/")
    model=os.getenv("AI_MODEL","gpt-4.1-mini")
    prompt=f"""Create a premium ecommerce festival campaign for Amma Home Foods, a Telangana homemade pickles and Pindi Vantalu brand. Event: {x.event}. Offer: {x.offer}. Products: {x.products}. Tone: {x.tone}. Return ONLY valid JSON with keys event,event_slug,theme,eyebrow,hero_title,hero_subtitle,announcement,offer_text,cta_text,cta_link,featured_category,show_countdown,show_announcement,sections. Do not invent a discount beyond the supplied offer."""
    try:
        rr=requests.post(f"{base}/chat/completions",headers={"Authorization":f"Bearer {key}","Content-Type":"application/json"},json={"model":model,"messages":[{"role":"system","content":"You are a senior ecommerce campaign copywriter. Output strict JSON."},{"role":"user","content":prompt}],"temperature":0.7},timeout=45)
        rr.raise_for_status(); content=rr.json()["choices"][0]["message"]["content"].strip()
        content=re.sub(r"^```(?:json)?|```$","",content).strip()
        data=json.loads(content)
        data.update({"name":f"{x.event} Campaign","approval_status":"draft","priority":80})
        return data
    except Exception as e: raise HTTPException(502,f"AI generation failed: {e}")
@app.put("/api/admin/campaigns/{cid}/email-schedule")
def schedule_campaign_email(cid: str, x: CampaignEmailScheduleIn, u=Depends(admin_user)):
    from bson import ObjectId

    try:
        campaign_oid = ObjectId(cid)
    except Exception:
        raise HTTPException(400, "Invalid campaign ID")

    campaign = db.campaigns.find_one({"_id": campaign_oid})
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    if campaign.get("approval_status") != "approved":
        raise HTTPException(400, "Approve the campaign before scheduling email")

    try:
        scheduled_at = datetime.fromisoformat(x.scheduled_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "scheduled_at must be an ISO-8601 date/time")

    # Treat timezone-naive times as India Standard Time.
    if scheduled_at.tzinfo is None:
        scheduled_at = scheduled_at.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
    scheduled_at = scheduled_at.astimezone(timezone.utc)

    if scheduled_at <= now():
        raise HTTPException(400, "Choose a future email send time")

    db.campaign_email_schedules.update_one(
        {"campaign_id": campaign_oid},
        {
            "$set": {
                "campaign_id": campaign_oid,
                "scheduled_at": scheduled_at,
                "status": "scheduled",
                "enabled": True,
                "updated_at": now(),
                "updated_by": u["_id"],
            },
            "$setOnInsert": {"created_at": now(), "created_by": u["_id"]},
        },
        upsert=True,
    )
    return {
        "ok": True,
        "message": "Campaign email scheduled. No email was sent by this request.",
        "scheduled_at": scheduled_at.isoformat(),
        "status": "scheduled",
    }

@app.post("/api/admin/coupons")
def create_coupon(x:CouponIn,u=Depends(admin_user)):
    code=x.code.strip().upper()
    if not re.fullmatch(r"[A-Z0-9_-]{3,32}",code): raise HTTPException(400,"Invalid coupon code")
    if x.discount_type not in {"percent","fixed"}: raise HTTPException(400,"Invalid discount type")
    try:
        discount_value = round_rupees(x.discount_value)
        min_subtotal = round_rupees(x.min_subtotal)
        max_uses = int(x.max_uses)
        max_discount = round_rupees(x.max_discount) if x.max_discount is not None else None
    except (TypeError, ValueError):
        raise HTTPException(400,"Invalid coupon amounts or usage limit")
    if discount_value <= 0 or min_subtotal < 0 or max_uses < 1:
        raise HTTPException(400,"Coupon values and usage limit must be positive")
    if x.discount_type=="percent" and discount_value > 100:
        raise HTTPException(400,"Percent must be between 1 and 100")
    if max_discount is not None and max_discount <= 0:
        raise HTTPException(400,"Maximum discount must be positive")
    d=x.model_dump()
    d["code"]=code
    d["discount_value"]=discount_value
    d["min_subtotal"]=min_subtotal
    d["max_uses"]=max_uses
    d["max_discount"]=max_discount
    d["used_count"]=0
    d["created_at"]=now(); d["updated_at"]=now()
    try: r=db.coupons.insert_one(d)
    except Exception: raise HTTPException(409,"Coupon code already exists")
    return {"ok":True,"id":str(r.inserted_id),"code":code}

@app.get("/api/coupons/validate")
def validate_coupon(code:str,subtotal:float):
    c=db.coupons.find_one({"code":code.strip().upper(),"active":True})
    if not c: raise HTTPException(404,"Coupon not found or inactive")
    try:
        subtotal_value = round_rupees(subtotal)
        min_subtotal = round_rupees(c.get("min_subtotal", 0))
        discount_value = round_rupees(c.get("discount_value", 0))
        max_uses = int(c.get("max_uses", 1))
        used = int(c.get("used_count", 0))
    except (TypeError, ValueError):
        raise HTTPException(400, "Coupon configuration is invalid")
    if subtotal_value < 0 or min_subtotal < 0 or discount_value <= 0 or max_uses < 1:
        raise HTTPException(400, "Coupon configuration is invalid")
    t=now()
    schedule_error = coupon_schedule_error(c, t)
    if schedule_error:
        raise HTTPException(400, schedule_error)
    if subtotal_value < min_subtotal:
        raise HTTPException(400,f"Minimum order value is ₹{min_subtotal:.0f}")
    if used >= max_uses:
        raise HTTPException(400,"Coupon usage limit reached")
    if c.get("discount_type") == "percent":
        if discount_value > 100:
            raise HTTPException(400,"Coupon configuration is invalid")
        discount = subtotal_value * discount_value / 100
    elif c.get("discount_type") == "fixed":
        discount = discount_value
    else:
        raise HTTPException(400,"Coupon configuration is invalid")
    if c.get("max_discount") is not None:
        try:
            max_discount = round_rupees(c["max_discount"])
        except ValueError:
            raise HTTPException(400,"Coupon configuration is invalid")
        if max_discount <= 0:
            raise HTTPException(400,"Coupon configuration is invalid")
        discount = min(discount,max_discount)
    discount=round_rupees(min(discount,subtotal_value))
    return {"valid":True,"code":c["code"],"discount":discount,"subtotal":subtotal_value}

@app.post("/api/admin/campaigns/broadcast")
def campaign_broadcast(x:BroadcastIn,u=Depends(admin_user)):
    c=db.campaigns.find_one({"_id":__import__("bson").ObjectId(x.campaign_id)})
    if not c: raise HTTPException(404,"Campaign not found")
    if x.channel not in {"whatsapp","email","instagram","push","android_push","sms"}: raise HTTPException(400,"Unsupported channel")
    if c.get("approval_status")!="approved": raise HTTPException(400,"Approve the campaign before broadcasting")
    subject=f"{c.get('event') or c.get('name')} — Amma Home Foods"
    cta_link_raw = str(c.get("cta_link") or "https://www.ammahomepickles.in/").strip()
    cta_link = validate_marketing_cta_url(cta_link_raw) or "https://www.ammahomepickles.in/"
    text = "\n\n".join(part for part in [
        str(c.get("announcement") or c.get("hero_title") or c.get("event") or c.get("name") or "Festival Specials").strip(),
        str(c.get("hero_title") or "").strip(),
        str(c.get("hero_subtitle") or "").strip(),
        str(c.get("offer_text") or "").strip(),
        f"Shop here: {cta_link}",
        "Amma Home Foods | Authentic Taste · Pure Love",
    ] if part)
    sent=0; failed=0
    if x.channel=="email":
        # Marketing mail is sent only to customers who explicitly opted in.
        # Never send a bulk marketing campaign to every account by default.
        recipients=list(db.users.find(
            {"role":"customer", "marketing_opt_in":True, "email":{"$type":"string", "$ne":""}},
            {"email":1, "name":1}
        ))
        event_name = html.escape(str(c.get("event") or c.get("name") or "Dasara"))
        title = html.escape(str(c.get("hero_title") or f"Happy {event_name}!"))
        subtitle = html.escape(str(c.get("hero_subtitle") or "Wishing you and your family joy, prosperity and happiness."))
        offer_text = html.escape(str(c.get("offer_text") or "Celebrate with Amma Home Foods festive specials."))
        cta_text = html.escape(str(c.get("cta_text") or "Shop festive offers"))
        cta_link = html.escape(validate_marketing_cta_url(str(c.get("cta_link") or "/")) or "https://www.ammahomepickles.in/", quote=True)
        hero_image = str(c.get("hero_image") or "").strip()
        # Only render a remote image when the campaign supplies an HTTPS image URL.
        poster_html = (
            f'<img src="{html.escape(hero_image, quote=True)}" alt="{title}" '
            'style="display:block;width:100%;max-width:620px;height:auto;border:0;border-radius:14px;margin:0 auto 24px;" />'
            if hero_image.startswith("https://") else ""
        )
        for r in recipients:
            recipient_email = str(r.get("email", "")).strip()
            if not recipient_email:
                failed += 1
                continue
            customer_name = html.escape(str(r.get("name") or "there"))
            email_html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f5f1e7;font-family:Arial,Helvetica,sans-serif;color:#24372b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f1e7;padding:24px 10px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fffdf6;border-radius:18px;overflow:hidden;">
<tr><td style="padding:26px 26px 10px;text-align:center;border-bottom:1px solid #eee5d4;">
<div style="font-size:25px;font-weight:700;letter-spacing:.2px;color:#24553b;">Amma Home Foods</div>
<div style="font-size:11px;letter-spacing:2px;color:#9b7431;margin-top:7px;">AUTHENTIC TASTE · PURE LOVE</div></td></tr>
<tr><td style="padding:24px 24px 8px;">{poster_html}
<p style="font-size:15px;margin:0 0 12px;">Dear {customer_name},</p>
<h1 style="font-family:Georgia,serif;font-size:30px;line-height:1.2;color:#9d2528;margin:0 0 14px;">{title}</h1>
<p style="font-size:16px;line-height:1.65;margin:0 0 14px;">{subtitle}</p>
<div style="background:#f7f0df;border-left:4px solid #c79b42;padding:16px;border-radius:8px;font-size:16px;line-height:1.6;"><strong>{offer_text}</strong></div>
<p style="font-size:14px;line-height:1.6;color:#526357;">Explore our homemade traditional pickles and Pindi Vantalu for your festive table. Available offers and prices are shown on our website.</p>
<p style="text-align:center;margin:26px 0;"><a href="{cta_link}" style="display:inline-block;background:#245b3d;color:#ffffff;text-decoration:none;font-weight:bold;padding:15px 26px;border-radius:9px;">{cta_text} &rarr;</a></p>
<p style="font-size:14px;line-height:1.6;">Thank you for being part of the Amma Home Foods family.</p>
<p style="font-size:15px;line-height:1.6;">With love,<br><strong>Team Amma Home Foods</strong></p></td></tr>
<tr><td style="background:#f0eadc;padding:16px 22px;text-align:center;font-size:11px;line-height:1.6;color:#6d766e;">You are receiving this festival email because you opted in to marketing updates from Amma Home Foods.<br>To stop receiving promotional emails, update your marketing preferences or contact our support team.</td></tr>
</table></td></tr></table></body></html>'''

            try:
                email_sent = send_resend_email(
                    recipient_email,
                    subject,
                    email_html,
                    purpose="offers",
                )
                if email_sent:
                    sent += 1
                else:
                    failed += 1
            except Exception:
                failed += 1

    elif x.channel=="whatsapp":
        recipients=list(db.users.find({"role":"customer","marketing_opt_in":True,"phone":{"$type":"string","$ne":""}},{"phone":1}))
        hero_image = str(c.get("hero_image") or "").strip()
        for r in recipients:
            try:
                phone = str(r.get("phone", "")).strip()
                # Do not automatically retry as text after an image-send failure:
                # a timeout can occur after WhatsApp accepted the media, and a fallback
                # could deliver the same campaign twice. Text-only delivery is used only
                # when the campaign has no image configured.
                if hero_image:
                    delivered = send_evolution_image_url(phone, hero_image, text)
                else:
                    delivered = send_account_whatsapp(phone, text)
                if delivered:
                    sent += 1
                else:
                    failed += 1
            except Exception: failed+=1
    elif x.channel=="sms":
        # Promotional SMS is strictly limited to customers who opted in and have a valid mobile.
        recipients=list(db.users.find(
            {"role":"customer", "marketing_opt_in":True, "phone":{"$type":"string", "$ne":""}},
            {"phone":1, "name":1}
        ))
        sms_text = " ".join(part for part in [
            str(c.get("announcement") or c.get("hero_title") or c.get("event") or c.get("name") or "Festival Specials").strip(),
            str(c.get("offer_text") or "").strip(),
            f"Shop: {cta_link}",
            "Amma Home Foods. To stop promotional SMS, update your marketing preferences.",
        ] if part)
        for r in recipients:
            try:
                if send_textbee_sms(str(r.get("phone") or ""), sms_text):
                    sent += 1
                else:
                    failed += 1
            except Exception:
                failed += 1
    elif x.channel=="instagram":
        token=os.getenv("INSTAGRAM_PAGE_ACCESS_TOKEN","").strip()
        image=c.get("hero_image","").strip()
        if not token or not image:
            raise HTTPException(503,"Instagram publishing requires INSTAGRAM_PAGE_ACCESS_TOKEN and a public campaign hero_image")
        account_id=os.getenv("INSTAGRAM_BUSINESS_ACCOUNT_ID","").strip()
        if not account_id: raise HTTPException(503,"INSTAGRAM_BUSINESS_ACCOUNT_ID is missing")
        try:
            rr=requests.post(f"https://graph.facebook.com/v20.0/{account_id}/media",params={"image_url":image,"caption":text,"access_token":token},timeout=30)
            rr.raise_for_status(); creation=rr.json()["id"]
            rr=requests.post(f"https://graph.facebook.com/v20.0/{account_id}/media_publish",params={"creation_id":creation,"access_token":token},timeout=30)
            rr.raise_for_status(); sent=1
        except Exception as e: raise HTTPException(502,f"Instagram publish failed: {e}")
    elif x.channel=="android_push":
        # Require both account-level marketing consent and this device's promotional consent.
        registered = list(db.android_push_tokens.find({"consent": True, "marketing_opt_in": True}))
        account_ids = list({device.get("user_id") for device in registered if device.get("user_id")})
        opted_in_users = {
            str(user["_id"])
            for user in db.users.find(
                {"_id": {"$in": account_ids}, "role": "customer", "marketing_opt_in": True},
                {"_id": 1},
            )
        }
        devices = [device for device in registered if str(device.get("user_id")) in opted_in_users]
        skipped = max(0, len(registered) - len(devices))
        if devices:
            try:
                messaging = _firebase_messaging()
            except Exception as exc:
                raise HTTPException(503, f"Firebase Android push is not configured: {type(exc).__name__}")
            hero_image = str(c.get("hero_image") or "").strip()
            push_title = str(c.get("hero_title") or c.get("name") or "Amma Home Foods")
            push_body = str(c.get("offer_text") or c.get("announcement") or "Discover our latest offers.")
            for device in devices:
                token = str(device.get("token") or "")
                if not token:
                    failed += 1
                    continue
                try:
                    notification_args = {"title": push_title, "body": push_body}
                    if hero_image.startswith("https://"):
                        notification_args["image"] = hero_image
                    inbox_id = f"marketing-campaign:{c['_id']}:{device.get('user_id')}"
                    db.customer_notifications.update_one(
                        {"_id": inbox_id},
                        {"$setOnInsert": {
                            "_id": inbox_id,
                            "user_id": device.get("user_id"),
                            "status": "marketing_campaign",
                            "type": "marketing_campaign",
                            "title": push_title[:180],
                            "message": push_body[:1000],
                            "campaign_id": str(c["_id"]),
                            "image_url": hero_image if hero_image.startswith("https://") else "",
                            "cta_link": cta_link,
                            "cta_text": str(c.get("cta_text") or "Shop Amma Home Foods"),
                            "created_at": now(),
                            "read_at": None,
                        }},
                        upsert=True,
                    )
                    messaging.send(messaging.Message(
                        notification=messaging.Notification(**notification_args),
                        data={
                            "type": "marketing_campaign",
                            "campaign_id": str(c["_id"]),
                            "target_path": f"/campaign/{c['_id']}",
                            "url": cta_link,
                            "image_url": hero_image if hero_image.startswith("https://") else "",
                            "cta_text": str(c.get("cta_text") or "Shop Amma Home Foods")[:80],
                        },
                        token=token,
                        android=messaging.AndroidConfig(
                            priority="high",
                            notification=messaging.AndroidNotification(
                                channel_id="marketing_updates_v2",
                                image=hero_image if hero_image.startswith("https://") else None,
                            ),
                        ),
                    ))
                    sent += 1
                except Exception as exc:
                    failed += 1
                    error_code = str(getattr(exc, "code", "") or type(exc).__name__)
                    if error_code.upper().endswith("UNREGISTERED"):
                        db.android_push_tokens.delete_one({"_id": device["_id"]})
                    print("ANDROID CAMPAIGN PUSH ERROR:", error_code[:100])
    else:
        # Push delivery is enabled when pywebpush/VAPID settings are installed.
        try:
            from pywebpush import webpush
        except ImportError:
            raise HTTPException(503,"Install pywebpush and configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT")
        vapid_private=os.getenv("VAPID_PRIVATE_KEY","").strip(); subject_vapid=os.getenv("VAPID_SUBJECT","mailto:orders@ammahomepickles.in")
        if not vapid_private: raise HTTPException(503,"VAPID_PRIVATE_KEY is missing")
        from pywebpush import WebPushException

        for r in db.push_subscriptions.find({"consent": True}):
            subscription = r.get("subscription")
            if not isinstance(subscription, dict):
                failed += 1
                continue

            try:
                webpush(
                    subscription_info=subscription,
                    data=json.dumps({
                        "title": c.get("hero_title", c.get("name")),
                        "body": c.get("offer_text", "Festival specials are live"),
                        "url": validate_marketing_cta_url(
                            str(c.get("cta_link") or "/")
                        ) or "https://www.ammahomepickles.in/",
                        "image": str(c.get("hero_image") or ""),
                    }),
                    vapid_private_key=vapid_private,
                    vapid_claims={"sub": subject_vapid},
                )
                sent += 1

            except WebPushException as exc:
                failed += 1
                response = getattr(exc, "response", None)
                status_code = getattr(response, "status_code", None)

                if status_code in (404, 410):
                    db.push_subscriptions.delete_one({"_id": r["_id"]})

            except Exception:
                failed += 1
    # Persist a truthful aggregate result; partial delivery must not look fully successful.
    status = "completed" if failed == 0 else ("failed" if sent == 0 else "completed_with_failures")
    db.marketing_broadcasts.insert_one({
        "campaign_id": c["_id"], "channel": x.channel, "status": status,
        "sent": sent, "failed": failed, "created_at": now(), "created_by": u["_id"],
    })
    return {
        "ok": status != "failed", "status": status, "sent": sent, "failed": failed,
        "message": f"{x.channel.title()} campaign finished: {sent} sent, {failed} failed.",
    }

def run_due_campaign_broadcasts():
    """Dispatch due broadcasts with an atomic claim; never retry an ambiguous send automatically."""
    if db is None:
        return
    current = now()

    # A process may die after a provider accepts a message. Do not resend these jobs:
    # move old leases to manual review because delivery may already have happened.
    stale_before = current - timedelta(hours=2)
    db.campaign_broadcast_schedules.update_many(
        {"status": "sending", "started_at": {"$lte": stale_before}},
        {"$set": {
            "status": "needs_review",
            "last_error": "Worker lease is older than 2 hours. Delivery is ambiguous; verify provider logs before any manual retry.",
            "updated_at": current,
        }},
    )

    due = list(db.campaign_broadcast_schedules.find({
        "status": "scheduled",
        "scheduled_at": {"$lte": current},
    }).sort("scheduled_at", ASCENDING).limit(10))
    for job in due:
        claimed_at = now()
        lease = db.campaign_broadcast_schedules.update_one(
            {"_id": job["_id"], "status": "scheduled"},
            {"$set": {"status": "sending", "started_at": claimed_at, "updated_at": claimed_at}},
        )
        if not lease.modified_count:
            continue
        try:
            # campaign_broadcast re-fetches the campaign and rechecks approval at send time.
            admin_id = job.get("created_by")
            result = campaign_broadcast(
                BroadcastIn(campaign_id=str(job["campaign_id"]), channel=job["channel"]),
                {"_id": admin_id},
            )
            result_status = result.get("status") if isinstance(result, dict) else None
            if result_status not in {"completed", "completed_with_failures", "failed"}:
                result_status = "failed"
                result = {
                    "ok": False, "status": "failed",
                    "message": "Broadcast handler returned an invalid result; inspect marketing_broadcasts before retrying.",
                }
            db.campaign_broadcast_schedules.update_one(
                {"_id": job["_id"], "status": "sending"},
                {"$set": {
                    "status": result_status, "result": result,
                    "completed_at": now(), "updated_at": now(),
                }},
            )

        except Exception as exc:
            safe_error = f"Broadcast failed: {type(exc).__name__}"
            db.campaign_broadcast_schedules.update_one(
                {"_id": job["_id"], "status": "sending"},
                {
                    "$set": {
                        "status": "failed",
                        "last_error": safe_error,
                        "updated_at": now(),
                    }
                },
            )
            print("CAMPAIGN BROADCAST SCHEDULER ERROR:", type(exc).__name__)

@app.post("/api/admin/campaigns/broadcast/schedule")
def schedule_campaign_broadcast(x: BroadcastScheduleIn, u=Depends(admin_user)):
    from bson import ObjectId
    try:
        campaign_oid = ObjectId(x.campaign_id)
    except Exception:
        raise HTTPException(400, "Invalid campaign ID")
    if x.channel not in {"whatsapp", "email", "push", "android_push", "sms"}:
        raise HTTPException(400, "Scheduling is supported for WhatsApp, email, SMS, browser push and Android push")
    campaign = db.campaigns.find_one({"_id": campaign_oid})
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    if campaign.get("approval_status") != "approved":
        raise HTTPException(400, "Approve the campaign before scheduling")
    try:
        scheduled_at = datetime.fromisoformat(x.scheduled_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "scheduled_at must be an ISO-8601 date/time")
    if scheduled_at.tzinfo is None:
        scheduled_at = scheduled_at.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
    scheduled_at = scheduled_at.astimezone(timezone.utc)
    if scheduled_at <= now():
        raise HTTPException(400, "Choose a future send time")
    job = {
        "campaign_id": campaign_oid, "channel": x.channel,
        "scheduled_at": scheduled_at, "status": "scheduled",
        "created_by": u["_id"], "created_at": now(), "updated_at": now(),
    }
    result = db.campaign_broadcast_schedules.insert_one(job)
    job["_id"] = result.inserted_id
    return {"ok": True, "schedule": clean_doc(job), "message": f"{x.channel.title()} campaign scheduled for {scheduled_at.astimezone(ZoneInfo('Asia/Kolkata')).strftime('%d %b %Y, %I:%M %p IST')}"}


@app.get("/api/admin/campaigns/broadcast/schedules")
def list_campaign_broadcast_schedules(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.campaign_broadcast_schedules.find({"created_by": u["_id"]}).sort("scheduled_at", DESCENDING).limit(100)]


# ---------- INDEPENDENT CUSTOMER MARKETING ----------
@app.get("/api/admin/marketing/customers")
def marketing_customers(q: str = "", limit: int = 2000, u=Depends(admin_user)):
    """Return a bounded customer audience list; no credentials or private addresses are exposed."""
    limit = max(1, min(int(limit), 2000))
    query = {"role": "customer"}
    customers = list(db.users.find(query, {"name": 1, "email": 1, "phone": 1, "marketing_opt_in": 1, "created_at": 1}).sort("created_at", DESCENDING).limit(2000))
    needle = q.strip().lower()
    if needle:
        customers = [c for c in customers if needle in " ".join([str(c.get("name") or ""), str(c.get("email") or ""), str(c.get("phone") or "")]).lower()]
    return [{"id": str(c["_id"]), "name": c.get("name") or "Customer", "email": c.get("email") or "", "phone": c.get("phone") or "", "marketing_opt_in": bool(c.get("marketing_opt_in")), "created_at": c.get("created_at")} for c in customers[:limit]]


@app.post("/api/admin/marketing/messages")
def create_custom_marketing_message(x: CustomMarketingMessageIn, u=Depends(admin_user)):
    from bson import ObjectId
    ids = list(dict.fromkeys(x.customer_ids))
    try:
        object_ids = [ObjectId(value) for value in ids]
    except Exception:
        raise HTTPException(400, "One or more selected customer IDs are invalid")
    if x.campaign_id:
        try: campaign_oid = ObjectId(x.campaign_id)
        except Exception: raise HTTPException(400, "Invalid campaign ID")
        campaign = db.campaigns.find_one({"_id": campaign_oid, "approval_status": "approved"})
        if not campaign: raise HTTPException(400, "Select an approved active campaign")
    else:
        campaign_oid = None
        campaign = None
    try:
        if x.image_url:
            image_parts = urlsplit(x.image_url.strip())
            image_port = image_parts.port
            if image_parts.scheme != "https" or image_parts.hostname not in {"res.cloudinary.com", "cloudinary.com"} or image_parts.username or image_parts.password or image_port:
                raise HTTPException(400, "Message images must be secure Cloudinary URLs. Upload the image from this screen.")
        cta_parts = urlsplit(x.cta_link.strip())
        cta_port = cta_parts.port
        if cta_parts.scheme != "https" or cta_parts.hostname not in {"ammahomepickles.in", "www.ammahomepickles.in", "wa.me", "www.whatsapp.com"} or cta_parts.username or cta_parts.password or cta_port:
            raise HTTPException(400, "CTA destination must be a secure Amma Home Foods or WhatsApp link.")
    except ValueError:
        raise HTTPException(400, "Image or CTA URL is invalid.")
    eligible = list(db.users.find({"_id": {"$in": object_ids}, "role": "customer", "marketing_opt_in": True}, {"_id": 1, "email": 1, "phone": 1}))
    if not eligible:
        raise HTTPException(400, "None of the selected customers currently have marketing consent")
    if x.channel in {"email", "both"} and not any(str(c.get("email") or "").strip() for c in eligible):
        raise HTTPException(400, "Selected eligible customers do not have email addresses")
    if x.channel in {"whatsapp", "both"} and not any(str(c.get("phone") or "").strip() for c in eligible):
        raise HTTPException(400, "Selected eligible customers do not have phone numbers")
    if x.channel == "android_push":
        push_user_ids = {str(d.get("user_id")) for d in db.android_push_tokens.find({"consent": True, "marketing_opt_in": True}, {"user_id": 1}) if d.get("user_id")}
        eligible = [c for c in eligible if str(c["_id"]) in push_user_ids]
        if not eligible:
            raise HTTPException(400, "No selected customers have a registered Android device with promotional push consent.")
    scheduled_at = now()
    if x.scheduled_at:
        try: scheduled_at = datetime.fromisoformat(x.scheduled_at.replace("Z", "+00:00"))
        except ValueError: raise HTTPException(400, "scheduled_at must be an ISO-8601 date/time")
        if scheduled_at.tzinfo is None: scheduled_at = scheduled_at.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
        scheduled_at = scheduled_at.astimezone(timezone.utc)
        if scheduled_at <= now(): raise HTTPException(400, "Choose a future send time")
    if campaign:
        campaign_start = parse_offer_datetime(campaign.get("start_at"))
        campaign_end = parse_offer_datetime(campaign.get("end_at"))
        if (campaign_start and scheduled_at < campaign_start) or (campaign_end and scheduled_at > campaign_end):
            raise HTTPException(400, "The selected campaign is not active at the requested send time. Choose a send time within its campaign dates.")
    eligible_ids = {str(c["_id"]) for c in eligible}
    if any(key not in eligible_ids for key in x.message_overrides):
        raise HTTPException(400, "A personalised message references a customer outside the eligible selection")
    if any(not isinstance(value, str) or not value.strip() or len(value) > 5000 for value in x.message_overrides.values()):
        raise HTTPException(400, "Personalised messages must contain 1–5000 characters")
    job = {
        "channel": x.channel, "subject": x.subject.strip() or "Amma Home Foods update",
        "message": x.message.strip(), "message_overrides": x.message_overrides, "campaign_id": campaign_oid,
        "image_url": x.image_url, "cta_text": x.cta_text.strip() or "Shop Amma Home Foods",
        "cta_link": x.cta_link.strip(),
        "customer_ids": [c["_id"] for c in eligible], "recipient_count": len(eligible), "cursor": 0,
        "scheduled_at": scheduled_at, "status": "queued", "sent": 0, "failed": 0, "skipped": 0,
        "created_by": u["_id"], "created_at": now(), "updated_at": now(),
    }
    result = db.marketing_message_jobs.insert_one(job)
    job["_id"] = result.inserted_id
    if scheduled_at <= now():
        threading.Thread(target=run_due_custom_marketing_messages, daemon=True).start()
    return {"ok": True, "job": clean_doc(job), "message": ("Message queued for immediate processing." if not x.scheduled_at else "Custom message scheduled successfully."), "eligible_recipients": len(eligible)}


@app.get("/api/admin/marketing/messages")
def list_custom_marketing_messages(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.marketing_message_jobs.find({"created_by": u["_id"]}).sort("created_at", DESCENDING).limit(100)]


@app.put("/api/admin/marketing/messages/{job_id}/schedule")
def reschedule_custom_marketing_message(job_id: str, x: CustomMarketingRescheduleIn, u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv = ObjectId(job_id)
    except Exception: raise HTTPException(400, "Invalid message job ID")
    try: scheduled_at = datetime.fromisoformat(x.scheduled_at.replace("Z", "+00:00"))
    except ValueError: raise HTTPException(400, "scheduled_at must be an ISO-8601 date/time")
    if scheduled_at.tzinfo is None: scheduled_at = scheduled_at.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
    scheduled_at = scheduled_at.astimezone(timezone.utc)
    if scheduled_at <= now(): raise HTTPException(400, "Choose a future send time")
    job = db.marketing_message_jobs.find_one({"_id": oidv, "created_by": u["_id"], "status": "queued"})
    if not job: raise HTTPException(409, "Only queued messages can be rescheduled")
    if job.get("campaign_id"):
        campaign = db.campaigns.find_one({"_id": job["campaign_id"], "approval_status": "approved"})
        if not campaign: raise HTTPException(400, "Linked campaign is no longer approved")
        start = parse_offer_datetime(campaign.get("start_at")); end = parse_offer_datetime(campaign.get("end_at"))
        if (start and scheduled_at < start) or (end and scheduled_at > end): raise HTTPException(400, "Choose a time within the linked campaign dates")
    db.marketing_message_jobs.update_one({"_id": oidv, "created_by": u["_id"], "status": "queued"}, {"$set": {"scheduled_at": scheduled_at, "updated_at": now()}})
    return {"ok": True, "message": "Scheduled message updated.", "scheduled_at": scheduled_at.isoformat()}


@app.delete("/api/admin/marketing/messages/{job_id}")
def cancel_custom_marketing_message(job_id: str, u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv = ObjectId(job_id)
    except Exception: raise HTTPException(400, "Invalid message job ID")
    result = db.marketing_message_jobs.update_one({"_id": oidv, "created_by": u["_id"], "status": "queued"}, {"$set": {"status": "cancelled", "cancelled_at": now(), "updated_at": now()}})
    if not result.modified_count: raise HTTPException(409, "Only queued messages can be cancelled")
    return {"ok": True, "message": "Scheduled message cancelled."}


@app.get("/api/admin/marketing/push-diagnostics")
def custom_marketing_push_diagnostics(u=Depends(admin_user)):
    """Read-only Firebase configuration and device-registration diagnostics; never sends a push."""
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    expected_project_id = os.getenv("FIREBASE_PROJECT_ID", "amma-home-foods-firebase").strip()
    service_account_project_id = ""
    json_valid = False
    config_error = ""
    if raw:
        try:
            service_account_info = json.loads(raw)
            service_account_project_id = str(service_account_info.get("project_id") or "").strip()
            json_valid = bool(service_account_project_id)
            if not json_valid:
                config_error = "Service-account JSON is missing project_id."
        except Exception:
            config_error = "Service-account setting is not valid JSON."
    else:
        config_error = "FIREBASE_SERVICE_ACCOUNT_JSON is not configured."

    try:
        import firebase_admin  # noqa: F401
        firebase_admin_available = True
    except Exception:
        firebase_admin_available = False

    project_matches = bool(
        json_valid and expected_project_id
        and service_account_project_id == expected_project_id
    )
    registered_devices = db.android_push_tokens.count_documents({})
    promotional_devices = db.android_push_tokens.count_documents({
        "consent": True, "marketing_opt_in": True,
    })
    order_devices = db.android_push_tokens.count_documents({
        "consent": True, "order_updates_opt_in": True,
    })
    return {
        "ok": bool(raw and json_valid and project_matches and firebase_admin_available),
        "firebase": {
            "service_account_configured": bool(raw),
            "service_account_json_valid": json_valid,
            "service_account_project_id": service_account_project_id or None,
            "expected_project_id": expected_project_id or None,
            "project_id_matches": project_matches,
            "firebase_admin_available": firebase_admin_available,
            "error": config_error or None,
        },
        "devices": {
            "registered": registered_devices,
            "promotional_consent": promotional_devices,
            "order_updates_consent": order_devices,
        },
        "note": "Configuration-only check. It does not send a test notification or expose device tokens.",
    }


@app.get("/api/admin/marketing/messages/{job_id}/deliveries")
def custom_marketing_deliveries(job_id: str, u=Depends(admin_user)):
    from bson import ObjectId
    try: oidv = ObjectId(job_id)
    except Exception: raise HTTPException(400, "Invalid message job ID")
    job = db.marketing_message_jobs.find_one({"_id": oidv, "created_by": u["_id"]})
    if not job: raise HTTPException(404, "Message job not found")
    rows = list(db.marketing_delivery_logs.find({"job_id": oidv}).sort("created_at", DESCENDING).limit(5000))
    customer_ids = list({r.get("customer_id") for r in rows if r.get("customer_id")})
    users = {str(c["_id"]): c for c in db.users.find({"_id": {"$in": customer_ids}}, {"name": 1, "email": 1, "phone": 1})}
    return [{**clean_doc(r), "customer": {"name": users.get(str(r.get("customer_id")), {}).get("name", "Customer"), "email": users.get(str(r.get("customer_id")), {}).get("email", ""), "phone": users.get(str(r.get("customer_id")), {}).get("phone", "")}} for r in rows]


# Optional external festival feed. It only creates drafts; it never auto-publishes.
@app.post("/api/admin/marketing/sync-calendar")
def sync_calendar(u=Depends(admin_user)):
    url=os.getenv("FESTIVAL_CALENDAR_URL","").strip()
    if not url: return {"ok":True,"created":0,"message":"No FESTIVAL_CALENDAR_URL configured; built-in 2026 Telangana calendar remains active."}
    try:
        data=requests.get(url,timeout=20).json()
    except Exception as e: raise HTTPException(502,f"Festival calendar fetch failed: {e}")
    created=0
    for ev in data if isinstance(data,list) else data.get("events",[]):
        if not ev.get("name") or not ev.get("date"): continue
        if not db.festival_events.find_one({"name":ev["name"],"date":ev["date"]}):
            db.festival_events.insert_one({**ev,"source":"external","created_at":now()}); created+=1
    return {"ok":True,"created":created}

@app.post("/api/admin/marketing/ai-image")
def ai_image(prompt:str,u=Depends(admin_user)):
    key=os.getenv("AI_API_KEY","").strip()
    if not key: raise HTTPException(503,"AI is not configured")
    base=os.getenv("AI_BASE_URL","https://api.openai.com/v1").rstrip("/")
    try:
        rr=requests.post(f"{base}/images/generations",headers={"Authorization":f"Bearer {key}","Content-Type":"application/json"},json={"model":os.getenv("AI_IMAGE_MODEL","gpt-image-1"),"prompt":prompt,"size":"1536x1024"},timeout=120)
        rr.raise_for_status(); d=rr.json(); items=d.get("data",[])
        if not items: raise ValueError("AI returned no image")
        item=items[0]
        if item.get("url"): return {"ok":True,"url":item["url"]}
        b64=item.get("b64_json")
        if b64:
            result=cloudinary.uploader.upload("data:image/png;base64,"+b64,folder="amma-home-foods/campaigns/ai",resource_type="image")
            return {"ok":True,"url":result.get("secure_url"),"public_id":result.get("public_id")}
        raise ValueError("Unsupported image response")
    except Exception as e: raise HTTPException(502,f"AI image generation failed: {e}")

@app.get("/api/notifications/mine")
def customer_notifications_mine(u=Depends(auth)):
    if u.get("role") != "customer":
        raise HTTPException(403, "Customer account required")
    query = {"user_id": u["_id"]}
    notifications = [
        clean_doc(item)
        for item in db.customer_notifications.find(query).sort("created_at", DESCENDING).limit(100)
    ]
    unread_count = db.customer_notifications.count_documents({
        **query,
        "$or": [{"read_at": None}, {"read_at": {"$exists": False}}],
    })
    return {"notifications": notifications, "unread_count": unread_count}


@app.post("/api/notifications/{notification_id}/read")
def customer_notification_read(notification_id: str, u=Depends(auth)):
    if u.get("role") != "customer":
        raise HTTPException(403, "Customer account required")
    result = db.customer_notifications.update_one(
        {"_id": notification_id, "user_id": u["_id"]},
        {"$set": {"read_at": now()}},
    )
    if result.matched_count != 1:
        raise HTTPException(404, "Notification not found")
    return {"ok": True}


@app.post("/api/notifications/read-all")
def customer_notifications_read_all(u=Depends(auth)):
    if u.get("role") != "customer":
        raise HTTPException(403, "Customer account required")
    result = db.customer_notifications.update_many(
        {
            "user_id": u["_id"],
            "$or": [{"read_at": None}, {"read_at": {"$exists": False}}],
        },
        {"$set": {"read_at": now()}},
    )
    return {"ok": True, "updated": result.modified_count}


@app.post("/api/push/android/register")
def register_android_push(x: AndroidPushRegistrationIn, u=Depends(auth)):
    token = x.token.strip()
    if not x.order_updates_opt_in and not x.marketing_opt_in:
        db.android_push_tokens.delete_one({"token": token, "user_id": u["_id"]})
        return {"ok": True, "registered": False, "message": "Android push preferences disabled."}
    db.android_push_tokens.update_one(
        {"token": token},
        {"$set": {
            "token": token,
            "user_id": u["_id"],
            "order_updates_opt_in": bool(x.order_updates_opt_in),
            "marketing_opt_in": bool(x.marketing_opt_in),
            "consent": True,
            "updated_at": now(),
        }, "$setOnInsert": {"created_at": now()}},
        upsert=True,
    )
    return {"ok": True, "registered": True}


@app.post("/api/push/android/unregister")
def unregister_android_push(x: AndroidPushTokenIn, u=Depends(auth)):
    result = db.android_push_tokens.delete_one({
        "token": x.token.strip(),
        "user_id": u["_id"],
    })
    return {"ok": True, "removed": result.deleted_count > 0}


@app.post("/api/push/subscribe")
def push_subscribe(subscription: dict):
    endpoint = str(subscription.get("endpoint") or "").strip()
    keys = subscription.get("keys")

    if (
        not endpoint.startswith("https://")
        or len(endpoint) > 4096
        or not isinstance(keys, dict)
        or not keys.get("p256dh")
        or not keys.get("auth")
    ):
        raise HTTPException(400, "Invalid browser push subscription")

    db.push_subscriptions.update_one(
        {"endpoint": endpoint},
        {
            "$set": {
                "endpoint": endpoint,
                "subscription": subscription,
                "updated_at": now(),
                "consent": True,
            }
        },
        upsert=True,
    )
    return {"ok": True}

@app.post("/api/push/unsubscribe")
def push_unsubscribe(subscription: dict):
    endpoint = str(subscription.get("endpoint") or "").strip()

    if not endpoint.startswith("https://") or len(endpoint) > 4096:
        raise HTTPException(400, "Invalid browser push endpoint")

    result = db.push_subscriptions.delete_one({
        "endpoint": endpoint
    })

    return {
        "ok": True,
        "removed": result.deleted_count > 0
    }


# ---------- WHATSAPP ORDERING + EVENT ORDER MANAGER ----------
WHATSAPP_AUTOMATION_HANDLERS = {}
try:
    try:
        from .whatsapp_automation import install_whatsapp_automation
    except ImportError:
        from app.whatsapp_automation import install_whatsapp_automation
    WHATSAPP_AUTOMATION_HANDLERS = install_whatsapp_automation(
        app,
        db=db,
        admin_user=admin_user,
        now=now,
        normalize_mobile=normalize_indian_mobile,
        product_variants=product_catalog_variants,
        variant_price=variant_price_snapshot,
        order_number=order_number,
        enqueue_job=enqueue_job,
        send_text=send_evolution_text,
        send_notification_email=send_notification_email,
        clean_doc=clean_doc,
    )
except Exception as automation_install_error:
    print("WHATSAPP AUTOMATION ROUTE INSTALL ERROR:", type(automation_install_error).__name__)


# ---------- REUSABLE FESTIVAL BULK ORDERS ----------
class BulkCampaignIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str = Field(min_length=2, max_length=120)
    eyebrow: str = Field(default="AMMA HOME FOODS · FESTIVAL SPECIAL", max_length=120)
    hero_title: str = Field(default="Festival Bulk Orders", max_length=140)
    hero_subtitle: str = Field(default="Order our complete catalogue for celebrations, schools, offices and events.", max_length=600)
    banner_image: str = Field(default="", max_length=1000)
    start_at: Optional[str] = Field(default=None, max_length=40)
    end_at: Optional[str] = Field(default=None, max_length=40)
    is_active: bool = False
    storefront_enabled: bool = False
    allow_direct_order: bool = True
    allow_enquiry: bool = True
    minimum_packs: int = Field(default=1, ge=1, le=10000)
    bulk_prices: dict[str, dict[str, float]] = Field(default_factory=dict)
    payment_policy: Literal["full_payment_before_production"] = "full_payment_before_production"
    categories: list[str] = Field(default_factory=list, max_length=30)
    product_ids: list[str] = Field(default_factory=list, max_length=500)

@app.get("/api/bulk-orders/active-campaign")
def public_bulk_order_campaign():
    current = now()
    campaigns = list(db.bulk_order_campaigns.find({"is_active": True}).sort([("start_at", ASCENDING), ("updated_at", DESCENDING)]).limit(100))
    live = []
    upcoming = []
    for campaign in campaigns:
        start = parse_offer_datetime(campaign.get("start_at"))
        end = parse_offer_datetime(campaign.get("end_at"))
        if end and end < current:
            continue
        if start and start > current:
            upcoming.append((start, campaign))
        else:
            live.append(campaign)
    chosen = live[0] if live else (sorted(upcoming, key=lambda item: item[0])[0][1] if upcoming else None)
    if not chosen:
        return {
            "name": "Festival Bulk Orders", "slug": "festival-bulk-orders",
            "eyebrow": "AMMA HOME FOODS · FESTIVAL SPECIAL",
            "hero_title": "Festival Bulk Orders",
            "hero_subtitle": "Explore our complete catalogue and order in bulk for celebrations, schools, offices and events.",
            "is_active": False, "storefront_enabled": False, "allow_direct_order": False, "allow_enquiry": False,
            "minimum_packs": 1, "bulk_prices": {}, "categories": [], "product_ids": [],
            "payment_policy": "full_payment_before_production",
        }
    return clean_doc(chosen)

@app.get("/api/admin/bulk-orders/campaigns")
def admin_bulk_campaigns(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.bulk_order_campaigns.find({}).sort([("updated_at", DESCENDING)])]

def validate_bulk_campaign_prices(prices):
    for variants in (prices or {}).values():
        if not isinstance(variants, dict):
            raise HTTPException(400, "Festival bulk prices must be grouped by product and pack size.")
        for value in variants.values():
            try:
                amount = float(value)
            except (TypeError, ValueError):
                raise HTTPException(400, "Festival bulk prices must be valid amounts.")
            if not __import__("math").isfinite(amount) or amount <= 0:
                raise HTTPException(400, "Festival bulk prices must be greater than zero.")
    return prices or {}


@app.post("/api/admin/bulk-orders/campaigns")
def admin_create_bulk_campaign(payload: BulkCampaignIn, u=Depends(admin_user)):
    data = payload.model_dump()
    data["bulk_prices"] = validate_bulk_campaign_prices(data.get("bulk_prices"))
    if data["is_active"]:
        db.bulk_order_campaigns.update_many({}, {"$set": {"is_active": False, "updated_at": now()}})
    stamp = now()
    data.update({"created_at": stamp, "updated_at": stamp, "created_by": u["_id"], "updated_by": u["_id"]})
    result = db.bulk_order_campaigns.insert_one(data)
    data["_id"] = result.inserted_id
    return clean_doc(data)

@app.put("/api/admin/bulk-orders/campaigns/{campaign_id}")
def admin_update_bulk_campaign(campaign_id: str, payload: BulkCampaignIn, u=Depends(admin_user)):
    try:
        oid = __import__("bson").ObjectId(campaign_id)
    except Exception:
        raise HTTPException(400, "Invalid festival campaign ID")
    if payload.is_active:
        db.bulk_order_campaigns.update_many({"_id": {"$ne": oid}}, {"$set": {"is_active": False, "updated_at": now()}})
    data = payload.model_dump()
    data["bulk_prices"] = validate_bulk_campaign_prices(data.get("bulk_prices"))
    data.update({"updated_at": now(), "updated_by": u["_id"]})
    result = db.bulk_order_campaigns.find_one_and_update(
        {"_id": oid}, {"$set": data},
        return_document=__import__("pymongo").ReturnDocument.AFTER,
    )
    if not result:
        raise HTTPException(404, "Festival bulk campaign not found")
    return clean_doc(result)

# ---------- SANKRANTI / FESTIVAL BULK ORDERS ----------
class BulkEnquiryItemIn(BaseModel):
    product_id: str = Field(min_length=1, max_length=64)
    weight: str = Field(min_length=1, max_length=80)
    quantity: int = Field(ge=1, le=100000)

class BulkEnquiryIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=10, max_length=15)
    email: Optional[EmailStr] = None
    city: str = Field(min_length=2, max_length=120)
    pincode: str = Field(default="", max_length=10)
    required_date: Optional[str] = Field(default=None, max_length=40)
    occasion: str = Field(default="Festival Bulk Order", max_length=100)
    campaign_id: Optional[str] = Field(default=None, max_length=64)
    notes: str = Field(default="", max_length=2000)
    products: list[BulkEnquiryItemIn] = Field(min_length=1, max_length=100)

class BulkEnquiryUpdateIn(BaseModel):
    status: Literal["new", "reviewing", "quoted", "accepted", "converted", "rejected", "closed"]
    quoted_total: Optional[float] = Field(default=None, ge=0, le=10000000)
    admin_note: str = Field(default="", max_length=2000)
    quote_expires_at: Optional[str] = Field(default=None, max_length=40)

class BulkProductionUpdateIn(BaseModel):
    production_status: Literal["scheduled", "in_preparation", "quality_check", "packed", "ready_to_dispatch", "dispatched", "delivered", "on_hold"]

@app.get("/api/bulk-orders/catalogue")
def bulk_order_catalogue():
    """Return active products with campaign-only prices; regular product records remain unchanged."""
    campaign = public_bulk_order_campaign()
    if not campaign.get("storefront_enabled", False):
        return []
    bulk_prices = campaign.get("bulk_prices") or {}
    rows = db.products.find({"is_active": True}).sort([("category", ASCENDING), ("name", ASCENDING)])
    result = []
    allowed_categories = campaign.get("categories") or []
    allowed_products = [str(value) for value in (campaign.get("product_ids") or [])]
    for row in rows:
        if allowed_categories and str(row.get("category") or "").casefold() not in {str(value).casefold() for value in allowed_categories}:
            continue
        if allowed_products and str(row.get("_id")) not in allowed_products:
            continue
        product = clean_product_doc(row)
        overrides = bulk_prices.get(str(row.get("_id")), {})
        if overrides:
            variants = product_catalog_variants(row)
            for variant in variants:
                custom = overrides.get(str(variant.get("weight")))
                if custom is not None:
                    variant["price"] = round_rupees(custom)
            product["prices"] = variants
            product["variants"] = variants
        result.append(product)
    return result

@app.post("/api/bulk-orders")
def create_bulk_enquiry(payload: BulkEnquiryIn, request: Request):
    if not normalize_indian_mobile(payload.phone):
        raise HTTPException(400, "Enter a valid Indian mobile number.")
    bulk_campaign = None
    bulk_minimum = 1
    if not payload.campaign_id:
        raise HTTPException(409, "Festival bulk ordering is currently unavailable.")
    if payload.campaign_id:
        try:
            campaign_oid = __import__("bson").ObjectId(payload.campaign_id)
        except Exception:
            raise HTTPException(400, "Invalid festival bulk campaign.")
        bulk_campaign = db.bulk_order_campaigns.find_one({"_id": campaign_oid, "is_active": True})
        if not bulk_campaign:
            raise HTTPException(409, "This festival bulk campaign is no longer active.")
        if not bulk_campaign.get("storefront_enabled", False):
            raise HTTPException(409, "Festival bulk ordering has not opened yet.")
        bulk_minimum = max(1, int(bulk_campaign.get("minimum_packs", 10) or 10))
        start_at = parse_offer_datetime(bulk_campaign.get("start_at"))
        end_at = parse_offer_datetime(bulk_campaign.get("end_at"))
        if (start_at and start_at > now()) or (end_at and end_at < now()):
            raise HTTPException(409, "This festival bulk campaign is outside its enquiry period.")
        if bulk_campaign.get("allow_enquiry") is False:
            raise HTTPException(400, "Quotation enquiries are disabled for this campaign.")
    snapshots = []
    for row in payload.products:
        if row.quantity < bulk_minimum:
            raise HTTPException(400, f"Each bulk product must meet the minimum of {bulk_minimum} packs.")
        product = find_product_by_reference(row.product_id, active_only=True)
        if not product:
            raise HTTPException(400, "One or more selected products are unavailable.")
        if bulk_campaign:
            allowed_categories = bulk_campaign.get("categories") or []
            allowed_products = [str(value) for value in (bulk_campaign.get("product_ids") or [])]
            if allowed_categories and str(product.get("category") or "").casefold() not in {str(value).casefold() for value in allowed_categories}:
                raise HTTPException(400, "This product is not included in the selected festival catalogue.")
            if allowed_products and str(product.get("_id")) not in allowed_products:
                raise HTTPException(400, "This product is not included in the selected festival catalogue.")
        variant = next((v for v in product_catalog_variants(product) if str(v.get("weight")) == row.weight), None)
        if not variant:
            raise HTTPException(400, f"Selected pack size is unavailable for {product.get('name', 'product')}.")
        pricing = variant_price_snapshot(product, variant)
        custom_bulk_price = ((bulk_campaign or {}).get("bulk_prices") or {}).get(str(product["_id"]), {}).get(str(row.weight))
        catalogue_price = float(custom_bulk_price) if custom_bulk_price is not None else float(pricing["price"])
        if catalogue_price <= 0:
            raise HTTPException(400, "Festival bulk prices must be greater than zero.")
        snapshots.append({
            "product_id": product["_id"], "name": product.get("name", ""),
            "category": product.get("category", ""), "images": product.get("images") or [],
            "weight": row.weight, "quantity": row.quantity,
            "catalogue_price": catalogue_price,
        })
    now_at = now()
    doc = {
        "enquiry_number": "AHF-BULK-" + now_at.strftime("%Y%m%d") + "-" + secrets.token_hex(3).upper(),
        "campaign": bulk_campaign.get("name") if bulk_campaign else payload.occasion.strip(), "campaign_id": bulk_campaign.get("_id") if bulk_campaign else None, "name": payload.name.strip(),
        "phone": payload.phone.strip(), "email": str(payload.email).strip().lower() if payload.email else "",
        "city": payload.city.strip(), "pincode": payload.pincode.strip(),
        "required_date": payload.required_date, "occasion": payload.occasion.strip(),
        "notes": payload.notes.strip(), "products": snapshots,
        "status": "new", "quoted_total": None, "payment_policy": "full_payment_before_production",
        "created_at": now_at, "updated_at": now_at,
        "source_ip_hash": hashlib.sha256(request_ip(request).encode()).hexdigest()[:24],
    }
    result = db.bulk_order_enquiries.insert_one(doc)
    doc["_id"] = result.inserted_id
    return {"ok": True, "message": "Bulk enquiry received. Our team will review your request and contact you.", "enquiry": clean_doc(doc)}

@app.get("/api/admin/bulk-orders/enquiries")
def admin_bulk_enquiries(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.bulk_order_enquiries.find({}).sort("created_at", DESCENDING).limit(500)]

@app.patch("/api/admin/bulk-orders/enquiries/{enquiry_id}")
def admin_update_bulk_enquiry(enquiry_id: str, payload: BulkEnquiryUpdateIn, u=Depends(admin_user)):
    try:
        oid = __import__("bson").ObjectId(enquiry_id)
    except Exception:
        raise HTTPException(400, "Invalid enquiry ID")
    enquiry = db.bulk_order_enquiries.find_one({"_id": oid})
    if not enquiry:
        raise HTTPException(404, "Bulk enquiry not found")
    if payload.status in {"quoted", "accepted", "converted"} and (payload.quoted_total is None or payload.quoted_total <= 0):
        raise HTTPException(400, "A valid quotation amount is required for this status.")
    update = {
        "status": payload.status, "quoted_total": payload.quoted_total,
        "admin_note": payload.admin_note.strip(), "quote_expires_at": payload.quote_expires_at,
        "updated_at": now(), "updated_by": u["_id"],
    }
    response = {"ok": True}
    if payload.status == "quoted":
        raw_token = secrets.token_urlsafe(32)
        update["quote_token_hash"] = hashlib.sha256(raw_token.encode()).hexdigest()
        update["quote_created_at"] = now()
        update["quote_expires_at"] = payload.quote_expires_at or (now() + timedelta(days=7)).isoformat()
        update["quote_paid_order_id"] = None
        base_url = os.getenv("PUBLIC_SITE_URL", "https://www.ammahomepickles.in").rstrip("/")
        response["quote_url"] = f"{base_url}/bulk-quote/{raw_token}"
        response["quote_link_expires_at"] = update["quote_expires_at"]
    db.bulk_order_enquiries.update_one({"_id": oid}, {"$set": update})
    response["enquiry"] = clean_doc(db.bulk_order_enquiries.find_one({"_id": oid}))
    return response

@app.get("/api/bulk-orders/quote/{token}")
def get_bulk_quote(token: str):
    if len(token) < 32 or len(token) > 128:
        raise HTTPException(404, "Quotation link is invalid or expired.")
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    enquiry = db.bulk_order_enquiries.find_one({"quote_token_hash": token_hash})
    if not enquiry or enquiry.get("status") != "quoted":
        raise HTTPException(404, "Quotation link is invalid or no longer available.")
    expiry = enquiry.get("quote_expires_at")
    if expiry:
        try:
            expiry_dt = expiry if isinstance(expiry, datetime) else datetime.fromisoformat(str(expiry).replace("Z", "+00:00"))
            if expiry_dt.tzinfo and now().tzinfo:
                expired = expiry_dt <= now()
            else:
                expired = expiry_dt.replace(tzinfo=None) <= now().replace(tzinfo=None)
            if expired:
                raise HTTPException(410, "This quotation has expired. Please contact Amma Home Foods.")
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(410, "This quotation has expired. Please contact Amma Home Foods.")
    if enquiry.get("quote_paid_order_id"):
        raise HTTPException(409, "This quotation has already been used.")
    return {
        "enquiry_number": enquiry.get("enquiry_number"),
        "campaign": enquiry.get("campaign"),
        "name": enquiry.get("name"),
        "phone": enquiry.get("phone"),
        "city": enquiry.get("city"),
        "pincode": enquiry.get("pincode"),
        "products": enquiry.get("products", []),
        "quoted_total": float(enquiry.get("quoted_total") or 0),
        "quote_expires_at": expiry,
        "payment_policy": "Full payment is required before production.",
    }

class BulkQuoteCheckoutIn(BaseModel):
    address_id: str = Field(min_length=1, max_length=64)

@app.post("/api/bulk-orders/quote/{token}/checkout")
def checkout_bulk_quote(token: str, payload: BulkQuoteCheckoutIn, u=Depends(auth)):
    if len(token) < 32 or len(token) > 128:
        raise HTTPException(404, "Quotation link is invalid or expired.")
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    enquiry = db.bulk_order_enquiries.find_one({"quote_token_hash": token_hash, "status": "quoted"})
    if not enquiry:
        raise HTTPException(404, "Quotation link is invalid or already used.")
    existing_order_id = enquiry.get("quote_paid_order_id")
    if existing_order_id:
        existing_order = db.orders.find_one({"_id": existing_order_id, "user_id": u["_id"]})
        if not existing_order:
            raise HTTPException(409, "This quotation checkout is already being processed.")
        if existing_order.get("payment_status") == "paid":
            raise HTTPException(409, "This quotation has already been paid.")
        if existing_order.get("payment_status") != "payment_pending":
            raise HTTPException(409, "This quotation checkout cannot be resumed. Please contact Amma Home Foods.")
        return {
            "id": str(existing_order["_id"]), "order_number": existing_order["order_number"],
            "key_id": os.getenv("RAZORPAY_KEY_ID", ""),
            "amount": rupees_to_paise(existing_order["total"]), "currency": "INR",
            "razorpay_order_id": existing_order["razorpay_order_id"],
        }
    expiry = enquiry.get("quote_expires_at")
    if expiry:
        try:
            expiry_dt = expiry if isinstance(expiry, datetime) else datetime.fromisoformat(str(expiry).replace("Z", "+00:00"))
            if expiry_dt.replace(tzinfo=None) <= now().replace(tzinfo=None):
                raise HTTPException(410, "This quotation has expired.")
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(410, "This quotation has expired.")
    customer_email = str(u.get("email") or "").strip().lower()
    customer_phone = str(u.get("phone") or "").strip()
    enquiry_email = str(enquiry.get("email") or "").strip().lower()
    enquiry_phone = str(enquiry.get("phone") or "").strip()
    if not ((enquiry_email and customer_email == enquiry_email) or (enquiry_phone and normalize_indian_mobile(customer_phone) == normalize_indian_mobile(enquiry_phone))):
        raise HTTPException(403, "Sign in with the same email address or mobile number used for this quotation.")
    try:
        address = db.addresses.find_one({
            "_id": __import__("bson").ObjectId(payload.address_id),
            "user_id": {"$in": _customer_address_owner_ids(u)}
        })
    except Exception:
        address = None
    if not address:
        raise HTTPException(400, "Choose a valid saved delivery address in your account.")
    account_phone = str(u.get("phone") or "").strip()
    if not normalize_indian_mobile(account_phone):
        raise HTTPException(400, "Add a valid mobile number to your account before payment.")
    shipping = {k: address.get(k) for k in ["label", "name", "phone", "address", "city", "state", "pincode"]}
    shipping["phone"] = account_phone
    quoted_total = round_rupees(enquiry.get("quoted_total") or 0)
    if quoted_total <= 0:
        raise HTTPException(400, "This quotation does not have a valid amount.")
    product_rows = enquiry.get("products") or []
    catalogue_total = sum(float(p.get("catalogue_price") or 0) * int(p.get("quantity") or 0) for p in product_rows)
    if not product_rows or catalogue_total <= 0:
        raise HTTPException(400, "Quotation product details are incomplete.")
    order_items = []
    allocated = 0.0
    for index, p in enumerate(product_rows):
        quantity = int(p.get("quantity") or 0)
        if quantity < 1:
            raise HTTPException(400, "Quotation contains an invalid quantity.")
        if index == len(product_rows) - 1:
            line_total = round(quoted_total - allocated, 2)
        else:
            line_total = round(quoted_total * (float(p.get("catalogue_price") or 0) * quantity) / catalogue_total, 2)
            allocated += line_total
        order_items.append({
            "product_id": p.get("product_id"), "name": p.get("name"),
            "weight": p.get("weight"), "quantity": quantity,
            "price": round(line_total / quantity, 2),
            "quoted_line_total": line_total,
            "catalogue_price": float(p.get("catalogue_price") or 0),
        })
    number = order_number()
    rz = razorpay.Client(auth=(os.getenv("RAZORPAY_KEY_ID", ""), os.getenv("RAZORPAY_KEY_SECRET", "")))
    try:
        razorpay_order = rz.order.create({
            "amount": rupees_to_paise(quoted_total), "currency": "INR",
            "receipt": number,
            "notes": {"order_number": number, "bulk_enquiry": str(enquiry.get("enquiry_number") or "")[:256], "customer_name": str(u.get("name") or "")[:256]},
        })
    except Exception as exc:
        print("BULK QUOTE RAZORPAY CREATE ERROR:", type(exc).__name__)
        raise HTTPException(502, "Unable to start secure payment. Please retry.")
    stamp = now()
    order_doc = {
        "order_number": number, "user_id": u["_id"],
        "customer_name": u.get("name") or enquiry.get("name") or "Customer",
        "email": customer_email, "phone": account_phone, "shipping": shipping,
        "items": order_items, "subtotal": quoted_total, "regular_subtotal": catalogue_total,
        "product_discount": max(0, round(catalogue_total - quoted_total, 2)),
        "delivery_charge": 0, "discount": 0, "coupon": None, "total": quoted_total,
        "payment_method": "razorpay", "payment_status": "payment_pending",
        "payment_created_at": stamp, "payment_verified_at": None, "cod_collected_at": None,
        "status": "payment_pending", "notes": f"Bulk quotation {enquiry.get('enquiry_number')}",
        "is_bulk_order": True, "bulk_order_status": "awaiting_payment",
        "production_status": "blocked_pending_payment",
        "bulk_enquiry_id": enquiry["_id"], "razorpay_order_id": razorpay_order["id"],
        "created_at": stamp, "updated_at": stamp,
        "status_history": [{"status": "payment_pending", "at": stamp, "source": "bulk_quote_checkout"}],
    }
    inserted = db.orders.insert_one(order_doc)
    db.bulk_order_enquiries.update_one(
        {"_id": enquiry["_id"], "status": "quoted", "quote_token_hash": token_hash, "quote_paid_order_id": None},
        {"$set": {"quote_paid_order_id": inserted.inserted_id, "updated_at": stamp}}
    )
    return {
        "id": str(inserted.inserted_id), "order_number": number,
        "key_id": os.getenv("RAZORPAY_KEY_ID", ""),
        "amount": rupees_to_paise(quoted_total), "currency": "INR",
        "razorpay_order_id": razorpay_order["id"],
    }

@app.get("/api/admin/bulk-orders/orders")
def admin_bulk_orders(u=Depends(admin_user)):
    return [clean_doc(x) for x in db.orders.find({"is_bulk_order": True}).sort("created_at", DESCENDING).limit(500)]

@app.patch("/api/admin/bulk-orders/orders/{order_id}/production")
def admin_update_bulk_production(order_id: str, payload: BulkProductionUpdateIn, u=Depends(admin_user)):
    try:
        oid = __import__("bson").ObjectId(order_id)
    except Exception:
        raise HTTPException(400, "Invalid order ID")
    order = db.orders.find_one({"_id": oid, "is_bulk_order": True})
    if not order:
        raise HTTPException(404, "Bulk order not found")
    if order.get("payment_status") != "paid":
        raise HTTPException(409, "Full payment must be verified before production can begin.")
    stamp = now()
    db.orders.update_one({"_id": oid, "is_bulk_order": True}, {"$set": {
        "production_status": payload.production_status,
        "bulk_order_status": payload.production_status,
        "updated_at": stamp, "production_updated_by": u["_id"],
    }, "$push": {"status_history": {"status": payload.production_status, "at": stamp, "source": "admin_bulk_production"}}})
    return {"ok": True, "order": clean_doc(db.orders.find_one({"_id": oid}))}
