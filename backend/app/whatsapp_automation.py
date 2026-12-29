"""
Amma Home Foods WhatsApp ordering and event-order management.
Routes are installed by main.py with existing authenticated/database helpers.
"""
import hashlib
import hmac
import html
import os
import re
import secrets
from datetime import datetime, timedelta
from typing import Any, Optional

import requests
from fastapi import Body, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field


class WhatsAppSettingsIn(BaseModel):
    enabled: bool = False
    auto_order_enabled: bool = False
    event_inquiry_enabled: bool = True
    cod_enabled: bool = True
    online_enabled: bool = True
    greeting: str = Field(default="Welcome to Amma Home Foods!", max_length=300)


class WhatsAppTestIn(BaseModel):
    phone: str
    message: str = Field(default="Amma Home Foods WhatsApp connection test.", max_length=1000)


class EventOrderIn(BaseModel):
    customer_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=10, max_length=18)
    email: Optional[EmailStr] = None
    event_type: str = Field(min_length=2, max_length=120)
    event_date: str = Field(default="", max_length=80)
    guest_count: int = Field(default=1, ge=1, le=100000)
    event_address: str = Field(default="", max_length=1000)
    items: list[dict[str, Any]] = Field(default_factory=list)
    notes: str = Field(default="", max_length=3000)
    status: str = "new"
    quoted_total: float = Field(default=0, ge=0)
    advance_required: float = Field(default=0, ge=0)
    advance_paid: float = Field(default=0, ge=0)


class BulkOrderIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=10, max_length=18)
    email: Optional[EmailStr] = None
    city: str = Field(min_length=2, max_length=160)
    products: list[dict[str, Any]] = Field(default_factory=list, min_items=1, max_items=100)
    notes: str = Field(default="", max_length=3000)


class EventPaymentLinkIn(BaseModel):
    amount: Optional[float] = Field(default=None, gt=0)


def install_whatsapp_automation(
    app,
    *,
    db,
    admin_user,
    now,
    normalize_mobile,
    product_variants,
    variant_price,
    order_number,
    enqueue_job,
    send_text,
    send_notification_email,
    clean_doc,
):
    allowed_event_statuses = {
        "new", "contacted", "quoted", "awaiting_advance", "confirmed",
        "preparing", "ready", "completed", "cancelled",
    }

    def config_doc():
        row = db.settings.find_one({"key": "whatsapp_automation"}) or {}
        value = row.get("value") or {}
        return {
            "enabled": bool(value.get("enabled", False)),
            "auto_order_enabled": bool(value.get("auto_order_enabled", False)),
            "event_inquiry_enabled": bool(value.get("event_inquiry_enabled", True)),
            "cod_enabled": bool(value.get("cod_enabled", True)),
            "online_enabled": bool(value.get("online_enabled", True)),
            "greeting": str(value.get("greeting") or "Welcome to Amma Home Foods!"),
        }

    def save_config(value):
        db.settings.update_one(
            {"key": "whatsapp_automation"},
            {"$set": {"key": "whatsapp_automation", "value": value, "updated_at": now()}},
            upsert=True,
        )

    def api_base():
        return os.getenv("EVOLUTION_GO_API_URL", "").strip().rstrip("/")

    def api_key():
        return os.getenv("EVOLUTION_GO_API_KEY", "").strip()

    def webhook_token():
        explicit = os.getenv("EVOLUTION_GO_WEBHOOK_SECRET", "").strip()
        if explicit:
            return explicit
        jwt_secret = os.getenv("JWT_SECRET", "").strip()
        instance_key = api_key()
        if not jwt_secret or not instance_key:
            return ""
        return hmac.new(jwt_secret.encode(), instance_key.encode(), hashlib.sha256).hexdigest()

    def public_backend_url():
        return (os.getenv("BACKEND_URL") or os.getenv("API_PUBLIC_URL") or "").strip().rstrip("/")

    def webhook_url():
        base = public_backend_url()
        token = webhook_token()
        if not base or not token:
            return ""
        return f"{base}/api/webhooks/evolution-go?token={token}"

    def event_order_doc(doc):
        return clean_doc(doc)

    def create_event_record(data, source="admin"):
        phone = normalize_mobile(data.get("phone", ""))
        if not phone:
            raise HTTPException(400, "Enter a valid Indian mobile number.")
        total = max(0.0, float(data.get("quoted_total", 0) or 0))
        advance_required = max(0.0, float(data.get("advance_required", 0) or 0))
        advance_paid = max(0.0, float(data.get("advance_paid", 0) or 0))
        if total > 0 and advance_paid > total:
            raise HTTPException(400, "Advance paid cannot exceed the quoted total.")
        if total > 0 and advance_required > total:
            raise HTTPException(400, "Advance required cannot exceed the quoted total.")
        status = str(data.get("status") or "new").strip().lower()
        if status not in allowed_event_statuses:
            raise HTTPException(400, "Invalid event status.")
        doc = {
            "event_number": "AHF-EVT-" + now().strftime("%Y%m%d") + "-" + secrets.token_hex(3).upper(),
            "customer_name": str(data.get("customer_name") or data.get("name") or "").strip(),
            "phone": phone,
            "email": str(data.get("email") or "").strip().lower(),
            "event_type": str(data.get("event_type") or "Bulk / Function Order").strip(),
            "event_date": str(data.get("event_date") or "").strip(),
            "guest_count": max(1, int(data.get("guest_count") or 1)),
            "event_address": str(data.get("event_address") or data.get("city") or "").strip(),
            "items": data.get("items") if isinstance(data.get("items"), list) else [],
            "notes": str(data.get("notes") or "").strip(),
            "status": status,
            "quoted_total": round(total, 2),
            "advance_required": round(advance_required, 2),
            "advance_paid": round(advance_paid, 2),
            "balance_due": round(max(0.0, total - advance_paid), 2),
            "payment_status": "paid" if total > 0 and advance_paid >= total else ("partial" if advance_paid > 0 else "pending"),
            "source": source,
            "created_at": now(),
            "updated_at": now(),
            "status_history": [{"status": status, "at": now(), "source": source}],
        }
        result = db.event_orders.insert_one(doc)
        doc["_id"] = result.inserted_id
        enqueue_job("event_admin_alert", {"event_order_id": str(result.inserted_id)}, dedupe_key=f"event-admin-alert:{result.inserted_id}")
        return doc

    def active_products():
        return list(db.products.find({"is_active": True}).sort([("category", 1), ("name", 1)]).limit(250))

    def price_rows(product):
        rows = []
        for v in product_variants(product):
            snap = variant_price(product, v)
            rows.append({
                "weight": str(v.get("weight") or ""),
                "price": float(snap.get("price") or 0),
                "regular_price": float(snap.get("regular_price") or 0),
            })
        return [x for x in rows if x["weight"] and x["price"] >= 0]

    def format_categories():
        products = active_products()
        categories = sorted({str(p.get("category") or "Other").strip() for p in products if p.get("name")})
        return categories, products

    reply_status_var = __import__("contextvars").ContextVar("whatsapp_reply_status", default=None)

    def reply(phone, text, message_id=None):
        ok = bool(send_text(phone, str(text)[:3900]))
        status = reply_status_var.get()
        if not ok and status is not None:
            status["ok"] = False
        try:
            db.whatsapp_messages.insert_one({
                "phone": phone,
                "direction": "outbound",
                "message": str(text)[:3900],
                "sent": ok,
                "source": "automation",
                "inbound_message_id": message_id,
                "created_at": now(),
            })
        except Exception:
            pass
        return ok

    def extract_text(data):
        message = data.get("message") or data.get("msg") or {}
        if not isinstance(message, dict):
            return ""
        for key in ("conversation", "text"):
            value = message.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        for key in ("extendedTextMessage", "imageMessage", "videoMessage", "documentMessage"):
            value = message.get(key)
            if isinstance(value, dict):
                caption = value.get("text") or value.get("caption")
                if isinstance(caption, str) and caption.strip():
                    return caption.strip()
        for key in ("buttonsResponseMessage", "templateButtonReplyMessage"):
            value = message.get(key)
            if isinstance(value, dict):
                selected = value.get("selectedButtonId") or value.get("selectedId") or value.get("selectedDisplayText")
                if selected:
                    return str(selected).strip()
        value = message.get("listResponseMessage")
        if isinstance(value, dict):
            nested = value.get("singleSelectReply") or {}
            selected = nested.get("selectedRowId") or value.get("title")
            if selected:
                return str(selected).strip()
        return ""

    def parse_incoming(payload):
        event = str(payload.get("event") or payload.get("type") or "").strip().lower()
        data = payload.get("data") or payload.get("payload") or {}
        if not isinstance(data, dict):
            return None
        key = data.get("key") or data.get("Key") or {}
        if not isinstance(key, dict):
            key = {}
        if key.get("fromMe") is True or data.get("fromMe") is True:
            return None
        jid = str(key.get("remoteJid") or key.get("chatId") or data.get("from") or data.get("remoteJid") or "").strip()
        if not jid or jid.endswith("@g.us") or jid.endswith("@broadcast") or jid.endswith("@newsletter"):
            return None
        raw_phone = jid.split("@", 1)[0].split(":", 1)[0]
        phone = normalize_mobile(raw_phone)
        if not phone:
            return None
        text = extract_text(data)
        if not text:
            return None
        msg_id = str(key.get("id") or data.get("id") or "").strip()
        timestamp = data.get("messageTimestamp") or data.get("timestamp") or ""
        if not msg_id:
            msg_id = hashlib.sha256(f"{phone}|{text}|{timestamp}".encode()).hexdigest()
        return {"event": event, "phone": phone, "text": text[:4000], "message_id": msg_id, "timestamp": str(timestamp)}

    def session_for(phone):
        row = db.whatsapp_sessions.find_one({"phone": phone}) or {}
        if row.get("updated_at") and row["updated_at"] < now() - timedelta(hours=24):
            row = {}
        return row

    def save_session(phone, session):
        session["phone"] = phone
        session["updated_at"] = now()
        db.whatsapp_sessions.update_one({"phone": phone}, {"$set": session}, upsert=True)

    def show_menu(phone, session, message_id=None):
        categories, products = format_categories()
        session.update({"state": "category", "category_list": categories, "product_ids": [], "selected_product_id": None})
        save_session(phone, session)
        if not products:
            return reply(phone, "Our menu is being updated. Please message us again shortly.", message_id)
        greeting = str(config_doc().get("greeting") or "Welcome to Amma Home Foods!")
        lines = [f"*{greeting}*", "", "*AMMA HOME FOODS — ORDER MENU*", "", "Choose a category by number:"]
        lines.extend(f"{i+1}. {category}" for i, category in enumerate(categories))
        lines += ["", "Reply EVENT for catering/function orders.", "Reply MENU anytime to restart."]
        return reply(phone, "\n".join(lines), message_id)

    def cart_text(cart):
        lines = ["*YOUR CART*"]
        total = 0.0
        for i, item in enumerate(cart, 1):
            line_total = float(item.get("price", 0) or 0) * int(item.get("quantity", 1) or 1)
            total += line_total
            lines.append(f"{i}. {item.get('name')} · {item.get('weight')} × {item.get('quantity')} = ₹{line_total:,.2f}")
        lines.append(f"\nItems subtotal: ₹{total:,.2f}")
        lines.append("\nReply ADD to continue shopping, CHECKOUT to place order, CLEAR to empty cart.")
        return "\n".join(lines)

    def order_summary(cart):
        total = sum(float(x.get("price", 0) or 0) * int(x.get("quantity", 1) or 1) for x in cart)
        lines = ["*ORDER REVIEW*"]
        for item in cart:
            lines.append(f"• {item.get('name')} · {item.get('weight')} × {item.get('quantity')}")
        lines.append(f"\nItems subtotal: ₹{total:,.2f}")
        delivery = db.settings.find_one({"key": "delivery"}) or {}
        if (delivery.get("value") or {}).get("enabled"):
            total += float((delivery.get("value") or {}).get("charge", 0) or 0)
        lines.append(f"Estimated total incl. delivery: ₹{total:,.2f}")
        return "\n".join(lines)

    def create_whatsapp_order(phone, session):
        checkout_id = str(session.get("checkout_id") or "")
        existing = db.orders.find_one({"whatsapp_checkout_id": checkout_id}) if checkout_id else None
        if existing:
            return existing, existing.get("payment_link_url", "")
        cart = session.get("cart") or []
        if not cart:
            raise ValueError("Your cart is empty. Reply MENU to start.")
        items = []
        subtotal = 0.0
        regular_subtotal = 0.0
        product_discount = 0.0
        ObjectId = __import__("bson").ObjectId
        for entry in cart:
            try:
                product = db.products.find_one({"_id": ObjectId(str(entry.get("product_id"))), "is_active": True})
            except Exception:
                product = None
            if not product:
                raise ValueError(f"{entry.get('name') or 'A product'} is no longer available. Reply MENU to refresh.")
            variant = next((v for v in product_variants(product) if str(v.get("weight")) == str(entry.get("weight"))), None)
            if not variant:
                raise ValueError(f"{product.get('name')} {entry.get('weight')} is unavailable. Reply MENU to refresh.")
            snap = variant_price(product, variant)
            quantity = max(1, min(100, int(entry.get("quantity") or 1)))
            price = float(snap.get("price") or 0)
            regular = float(snap.get("regular_price") or price)
            discount = float(snap.get("discount") or 0) * quantity if snap.get("offer_applied") else 0.0
            items.append({
                "product_id": product["_id"], "name": product.get("name", ""),
                "weight": str(entry.get("weight")), "quantity": quantity,
                "price": price, "regular_price": regular,
                "product_discount": round(discount, 2),
                "offer_applied": bool(snap.get("offer_applied")),
                "offer_label": str(snap.get("offer_label") or ""),
            })
            subtotal += price * quantity
            regular_subtotal += regular * quantity
            product_discount += discount
        delivery_settings = db.settings.find_one({"key": "delivery"}) or {}
        delivery_value = delivery_settings.get("value") or delivery_settings
        delivery = float(delivery_value.get("charge", 0) or 0) if delivery_value.get("enabled") else 0.0
        total = round(subtotal + delivery, 2)
        payment_method = str(session.get("payment_method") or "cod").lower()
        number = order_number()
        payment_link = {}
        if payment_method == "razorpay":
            key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
            key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
            if not key_id or not key_secret:
                raise ValueError("Online payment is not configured right now. Reply COD to choose Cash on Delivery.")
            customer = {"name": session.get("customer_name") or "WhatsApp Customer", "contact": "+" + phone}
            if session.get("email"):
                customer["email"] = session["email"]
            payload = {
                "amount": int(round(total * 100)), "currency": "INR",
                "accept_partial": False, "reference_id": number,
                "description": f"Amma Home Foods order {number}",
                "customer": customer, "notify": {"sms": False, "email": False},
                "reminder_enable": False,
                "callback_url": "https://ammahomepickles.in/track?order=" + number,
                "callback_method": "get",
                "notes": {"order_number": number, "source": "whatsapp"},
            }
            try:
                response = requests.post(
                    "https://api.razorpay.com/v1/payment_links",
                    auth=(key_id, key_secret), json=payload, timeout=25,
                )
                if not response.ok:
                    raise ValueError("Razorpay could not create the payment link.")
                payment_link = response.json()
            except requests.RequestException:
                raise ValueError("Could not connect to the payment service. Please choose COD or try again.")
        status = "pending" if payment_method == "cod" else "payment_pending"
        doc = {
            "order_number": number, "user_id": None,
            "customer_name": str(session.get("customer_name") or "WhatsApp Customer"),
            "email": str(session.get("email") or ""), "phone": phone,
            "shipping": {
                "label": "WhatsApp", "name": str(session.get("customer_name") or "WhatsApp Customer"),
                "phone": phone, "address": str(session.get("address") or ""),
                "city": "", "state": "", "pincode": str(session.get("pincode") or ""),
            },
            "items": items, "subtotal": round(subtotal, 2),
            "regular_subtotal": round(regular_subtotal, 2),
            "product_discount": round(product_discount, 2),
            "delivery_charge": delivery, "discount": 0.0, "coupon": None,
            "total": total, "payment_method": payment_method,
            "payment_status": "pending" if payment_method == "cod" else "payment_pending",
            "payment_created_at": now() if payment_method == "razorpay" else None,
            "payment_verified_at": None, "cod_collected_at": None,
            "status": status, "notes": "Placed through WhatsApp ordering automation.",
            "source": "whatsapp", "whatsapp_checkout_id": checkout_id,
            "created_at": now(), "updated_at": now(),
            "status_history": [{"status": status, "at": now(), "source": "whatsapp_order_created"}],
        }
        if payment_link:
            doc["payment_link_id"] = payment_link.get("id")
            doc["payment_link_url"] = payment_link.get("short_url")
        result = db.orders.insert_one(doc)
        doc["_id"] = result.inserted_id
        if payment_method == "cod":
            enqueue_job("order_confirmation", {"order_id": str(doc["_id"]), "email_kind": "order_confirmation"}, dedupe_key=f"order-confirmation:{doc['_id']}")
            enqueue_job("admin_order_alert", {"order_id": str(doc["_id"])}, dedupe_key=f"admin-order-alert:{doc['_id']}")
        return doc, str(payment_link.get("short_url") or "")

    def handle_text(phone, text, message_id):
        cfg = config_doc()
        if not cfg["enabled"]:
            reply(phone, "Thanks for messaging Amma Home Foods. WhatsApp ordering is temporarily unavailable. Please place your order on our website.", message_id)
            return
        session = session_for(phone)
        lower = text.strip().lower()
        if lower in {"hi", "hello", "hey", "menu", "start", "restart"}:
            if not cfg["auto_order_enabled"]:
                reply(phone, "WhatsApp product ordering is currently disabled. You can still reply EVENT for catering/function enquiries.", message_id)
                return
            session = {"cart": [], "state": "menu"}
            show_menu(phone, session, message_id)
            return
        if lower in {"event", "events", "catering", "function", "bulk", "bulk order"}:
            if not cfg["event_inquiry_enabled"]:
                reply(phone, "Please contact Amma Home Foods for event and bulk orders.", message_id)
                return
            session.update({"state": "event_type", "event_data": {}, "cart": session.get("cart", [])})
            save_session(phone, session)
            reply(phone, "Let's record your event enquiry. What is the event type (wedding, birthday, school, catering, festival, etc.)?", message_id)
            return
        state = session.get("state") or "menu"
        if not cfg["auto_order_enabled"] and not str(state).startswith("event_") and lower not in {"cancel", "stop"}:
            reply(phone, "WhatsApp product ordering is currently disabled. Reply EVENT for catering/function enquiries.", message_id)
            return
        if lower in {"cancel", "stop"}:
            save_session(phone, {"state": "menu", "cart": [], "cancelled_at": now()})
            reply(phone, "Your current WhatsApp order draft was cancelled. Reply MENU to browse again.", message_id)
            return
        if state in {"menu", "category"}:
            if not cfg["auto_order_enabled"]:
                reply(phone, "WhatsApp product ordering is currently disabled. Reply EVENT for catering/function enquiries.", message_id)
                return
            categories, _ = format_categories()
            selected = None
            if lower.isdigit():
                n = int(lower)
                if 1 <= n <= len(categories):
                    selected = categories[n-1]
            if not selected:
                selected = next((c for c in categories if c.lower() == lower or lower in c.lower()), None)
            if not selected:
                show_menu(phone, session, message_id)
                return
            products = [p for p in active_products() if str(p.get("category") or "Other").strip() == selected]
            session.update({"state": "product_list", "selected_category": selected, "product_ids": [str(p["_id"]) for p in products]})
            save_session(phone, session)
            rows = [f"*{selected}* — choose a product:"]
            for i, product in enumerate(products, 1):
                prices = price_rows(product)
                pricing = " | ".join(f"{v['weight']}: ₹{v['price']:,.0f}" for v in prices)
                rows.append(f"{i}. {product.get('name')} — {pricing}")
            rows.append("\nReply with product number. MENU to restart.")
            reply(phone, "\n".join(rows)[:3900], message_id)
            return
        if state == "product_list":
            product_ids = session.get("product_ids") or []
            selected_id = ""
            if lower.isdigit() and 1 <= int(lower) <= len(product_ids):
                selected_id = product_ids[int(lower)-1]
            if not selected_id:
                product = next((p for p in active_products() if str(p.get("name","")).lower() == lower), None)
                selected_id = str(product["_id"]) if product else ""
            try:
                product = db.products.find_one({"_id": __import__("bson").ObjectId(selected_id), "is_active": True}) if selected_id else None
            except Exception:
                product = None
            if not product:
                reply(phone, "Please reply with a product number from the list, or MENU to restart.", message_id)
                return
            variants = price_rows(product)
            if not variants:
                reply(phone, "This product has no active pack prices. Please choose another product.", message_id)
                return
            session.update({"state": "variant", "selected_product_id": str(product["_id"]), "variant_rows": variants})
            save_session(phone, session)
            rows = [f"*{product.get('name')}* — choose pack size:"]
            rows.extend(f"{i}. {v['weight']} — ₹{v['price']:,.2f}" for i, v in enumerate(variants, 1))
            rows.append("\nReply with pack number or size.")
            reply(phone, "\n".join(rows), message_id)
            return
        if state == "variant":
            variants = session.get("variant_rows") or []
            selected = None
            if lower.isdigit() and 1 <= int(lower) <= len(variants):
                selected = variants[int(lower)-1]
            if not selected:
                selected = next((v for v in variants if str(v["weight"]).lower() == lower), None)
            if not selected:
                reply(phone, "Choose a valid pack number or size from the list.", message_id)
                return
            product = db.products.find_one({"_id": __import__("bson").ObjectId(session.get("selected_product_id"))})
            session.update({"state": "quantity", "selected_weight": selected["weight"], "selected_price": selected["price"], "selected_product_name": product.get("name","") if product else ""})
            save_session(phone, session)
            reply(phone, f"{selected['weight']} selected at ₹{selected['price']:,.2f}. How many packs would you like? (1–100)", message_id)
            return
        if state == "quantity":
            if not lower.isdigit() or not 1 <= int(lower) <= 100:
                reply(phone, "Please enter a quantity from 1 to 100.", message_id)
                return
            cart = session.get("cart") or []
            entry = {
                "product_id": session.get("selected_product_id"),
                "name": session.get("selected_product_name"),
                "weight": session.get("selected_weight"),
                "price": float(session.get("selected_price") or 0),
                "quantity": int(lower),
            }
            cart.append(entry)
            session.update({"state": "cart", "cart": cart})
            save_session(phone, session)
            reply(phone, cart_text(cart), message_id)
            return
        if state == "cart":
            if lower in {"clear", "empty"}:
                session["cart"] = []
                save_session(phone, session)
                show_menu(phone, session, message_id)
                return
            if lower in {"add", "more", "menu"}:
                show_menu(phone, session, message_id)
                return
            if lower in {"checkout", "buy", "place order"}:
                if not session.get("cart"):
                    show_menu(phone, session, message_id)
                    return
                session.update({"state": "checkout_name", "checkout_id": secrets.token_urlsafe(18)})
                save_session(phone, session)
                reply(phone, order_summary(session["cart"]) + "\n\nPlease enter the name for this order.", message_id)
                return
            reply(phone, cart_text(session.get("cart") or []), message_id)
            return
        if state == "checkout_name":
            if len(text.strip()) < 2:
                reply(phone, "Please enter the customer name.", message_id)
                return
            session.update({"customer_name": text.strip()[:120], "state": "checkout_address"})
            save_session(phone, session)
            reply(phone, "Please send the complete delivery address, including city, state and 6-digit PIN code.", message_id)
            return
        if state == "checkout_address":
            pin = re.search(r"\b[1-9][0-9]{5}\b", text)
            if not pin:
                reply(phone, "Please include a valid 6-digit Indian PIN code in the address.", message_id)
                return
            session.update({"address": text.strip()[:1000], "pincode": pin.group(0), "state": "checkout_email"})
            save_session(phone, session)
            reply(phone, "Email for the order receipt? Enter an email address, or type SKIP.", message_id)
            return
        if state == "checkout_email":
            if lower not in {"skip", "no", "none"}:
                if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", text.strip()):
                    reply(phone, "Enter a valid email address or type SKIP.", message_id)
                    return
                session["email"] = text.strip().lower()
            session.update({"state": "checkout_payment"})
            save_session(phone, session)
            methods = []
            if cfg["cod_enabled"]:
                methods.append("COD")
            razorpay_ready = bool(os.getenv("RAZORPAY_KEY_ID", "").strip() and os.getenv("RAZORPAY_KEY_SECRET", "").strip())
            if cfg["online_enabled"] and razorpay_ready:
                methods.append("ONLINE")
            reply(phone, "Choose payment: " + " or ".join(methods) + ". Reply with COD or ONLINE.", message_id)
            return
        if state == "checkout_payment":
            method = "cod" if lower in {"cod", "cash", "cash on delivery"} else "razorpay" if lower in {"online", "pay online", "razorpay"} else ""
            razorpay_ready = bool(os.getenv("RAZORPAY_KEY_ID", "").strip() and os.getenv("RAZORPAY_KEY_SECRET", "").strip())
            if not method or (method == "cod" and not cfg["cod_enabled"]) or (method == "razorpay" and (not cfg["online_enabled"] or not razorpay_ready)):
                reply(phone, "Please choose an available payment method: COD or ONLINE.", message_id)
                return
            session.update({"payment_method": method, "state": "review"})
            save_session(phone, session)
            reply(phone, order_summary(session.get("cart") or []) + f"\nPayment: {'Cash on Delivery' if method == 'cod' else 'Online payment link'}\n\nReply CONFIRM to place this order, or CANCEL.", message_id)
            return
        if state == "review":
            if lower not in {"confirm", "yes", "place order"}:
                reply(phone, "Reply CONFIRM to place the order, or CANCEL to stop.", message_id)
                return
            try:
                order, payment_url = create_whatsapp_order(phone, session)
            except ValueError as exc:
                reply(phone, str(exc), message_id)
                return
            session.update({"state": "order_created", "order_id": str(order["_id"]), "order_number": order.get("order_number"), "cart": []})
            save_session(phone, session)
            message = f"Thank you, {order.get('customer_name')}! Your order {order.get('order_number')} has been created.\nStatus: {order.get('status')}\nTrack: https://ammahomepickles.in/track?order={order.get('order_number')}"
            if payment_url:
                message += f"\nPay securely here: {payment_url}\nYour order will be confirmed after payment verification."
            else:
                message += "\nPayment: Cash on Delivery. We will send order updates here."
            reply(phone, message, message_id)
            return
        if state == "order_created":
            reply(phone, f"Your order {session.get('order_number')} is recorded.\nTrack: https://ammahomepickles.in/track?order={session.get('order_number')}\nReply MENU to place another order.", message_id)
            return
        if state.startswith("event_"):
            event_data = session.get("event_data") or {}
            if state == "event_type":
                event_data["event_type"] = text.strip()[:120]
                session.update({"state": "event_date", "event_data": event_data})
                save_session(phone, session)
                reply(phone, "What is the event date? (Example: 15 Dec 2026)", message_id)
                return
            if state == "event_date":
                event_data["event_date"] = text.strip()[:80]
                session.update({"state": "event_guests", "event_data": event_data})
                save_session(phone, session)
                reply(phone, "Approximately how many guests / plates / packs?", message_id)
                return
            if state == "event_guests":
                if not lower.isdigit() or not 1 <= int(lower) <= 100000:
                    reply(phone, "Please enter the approximate guest or pack count as a number.", message_id)
                    return
                event_data["guest_count"] = int(lower)
                session.update({"state": "event_name", "event_data": event_data})
                save_session(phone, session)
                reply(phone, "What name should we put on the event enquiry?", message_id)
                return
            if state == "event_name":
                event_data["customer_name"] = text.strip()[:120]
                session.update({"state": "event_address", "event_data": event_data})
                save_session(phone, session)
                reply(phone, "Where is the event / delivery location? Include city and PIN if known.", message_id)
                return
            if state == "event_address":
                event_data["event_address"] = text.strip()[:1000]
                event_data["phone"] = phone
                event_data["source"] = "whatsapp"
                event_data["status"] = "new"
                event_data["quoted_total"] = 0
                event_data["advance_required"] = 0
                event_data["advance_paid"] = 0
                event = create_event_record(event_data, source="whatsapp")
                session.update({"state": "menu", "event_order_id": str(event["_id"]), "cart": []})
                save_session(phone, session)
                reply(phone, f"Your event enquiry {event.get('event_number')} has been received. Our team will review it and contact you on WhatsApp.\nReply MENU to shop regular products.", message_id)
                return
        show_menu(phone, session, message_id)

    def process_inbound_job(payload):
        inbound_id = payload.get("inbound_id")
        try:
            inbound = db.whatsapp_inbound_messages.find_one({"_id": __import__("bson").ObjectId(str(inbound_id))})
        except Exception:
            inbound = None
        if not inbound:
            return True
        if inbound.get("status") == "processed":
            return True
        try:
            reply_status = {"ok": True}
            reply_token = reply_status_var.set(reply_status)
            try:
                handle_text(inbound["phone"], inbound["text"], inbound.get("message_id"))
            finally:
                reply_status_var.reset(reply_token)
            if not reply_status["ok"]:
                db.whatsapp_inbound_messages.update_one(
                    {"_id": inbound["_id"]},
                    {"$set": {"status": "failed", "last_error": "Evolution Go send failed", "updated_at": now()}},
                )
                return False
            db.whatsapp_inbound_messages.update_one(
                {"_id": inbound["_id"]},
                {"$set": {"status": "processed", "processed_at": now(), "updated_at": now()}},
            )
            return True
        except Exception as exc:
            db.whatsapp_inbound_messages.update_one(
                {"_id": inbound["_id"]},
                {"$set": {"status": "failed", "last_error": type(exc).__name__, "updated_at": now()}},
            )
            return False

    def process_event_alert_job(payload):
        try:
            event = db.event_orders.find_one({"_id": __import__("bson").ObjectId(str(payload.get("event_order_id")))})
        except Exception:
            event = None
        if not event:
            return True
        admin_email = os.getenv("ADMIN_ALERT_EMAIL", "").strip()
        if not admin_email:
            return True
        body = "\\n".join([
            f"Event: {html.escape(str(event.get('event_number','')))}",
            f"Customer: {html.escape(str(event.get('customer_name','')))}",
            f"Phone: {html.escape(str(event.get('phone','')))}",
            f"Type: {html.escape(str(event.get('event_type','')))}",
            f"Date: {html.escape(str(event.get('event_date','')))}",
            f"Guests: {html.escape(str(event.get('guest_count','')))}",
            f"Location: {html.escape(str(event.get('event_address','')))}",
            f"Notes: {html.escape(str(event.get('notes','')))}",
            f"Source: {html.escape(str(event.get('source','')))}",
        ])
        result = send_notification_email(
            admin_email,
            f"Amma Home Foods — Event enquiry {event.get('event_number','')}",
            "New event / bulk enquiry",
            body,
            purpose="orders",
        )
        return bool(result)

    @app.get("/api/admin/whatsapp/settings")
    def admin_whatsapp_settings(u=Depends(admin_user)):
        cfg = config_doc()
        return {
            **cfg,
            "provider_configured": bool(api_base() and api_key()),
            "webhook_secret_configured": bool(webhook_token()),
            "public_backend_configured": bool(public_backend_url()),
            "razorpay_configured": bool(os.getenv("RAZORPAY_KEY_ID", "").strip() and os.getenv("RAZORPAY_KEY_SECRET", "").strip()),
            "pending_inbound_count": db.whatsapp_inbound_messages.count_documents({"status": "pending"}),
            "failed_inbound_count": db.whatsapp_inbound_messages.count_documents({"status": {"$in": ["failed", "queue_failed"]}}),
            "active_sessions": db.whatsapp_sessions.count_documents({"updated_at": {"$gte": now() - timedelta(hours=24)}}),
            "event_orders_count": db.event_orders.count_documents({}),
            "last_webhook_configured_at": (db.settings.find_one({"key": "whatsapp_automation"}) or {}).get("webhook_configured_at"),
        }

    @app.put("/api/admin/whatsapp/settings")
    def update_admin_whatsapp_settings(x: WhatsAppSettingsIn, u=Depends(admin_user)):
        cfg = x.dict()
        razorpay_ready = bool(os.getenv("RAZORPAY_KEY_ID", "").strip() and os.getenv("RAZORPAY_KEY_SECRET", "").strip())
        if not cfg["cod_enabled"] and not (cfg["online_enabled"] and razorpay_ready):
            raise HTTPException(400, "Enable COD or configure Razorpay before saving payment options.")
        save_config(cfg)
        return {"ok": True, **cfg}

    @app.post("/api/admin/whatsapp/test-connection")
    def admin_whatsapp_test_connection(u=Depends(admin_user)):
        base, key = api_base(), api_key()
        if not base or not key:
            raise HTTPException(503, "Evolution Go API URL and instance token must be configured in the backend environment.")
        try:
            response = requests.get(f"{base}/instance/status", headers={"apikey": key}, timeout=15)
            if not response.ok:
                raise HTTPException(502, f"Evolution Go status returned HTTP {response.status_code}.")
            body = response.json() if response.content else {}
            data = body.get("data") if isinstance(body, dict) else {}
            raw_status = str((data or {}).get("status") or body.get("status") or "").strip().lower()
            connected_value = (data or {}).get("connected", (data or {}).get("Connected", False))
            logged_in_value = (data or {}).get("loggedIn", (data or {}).get("logged_in", (data or {}).get("LoggedIn", False)))
            connected = raw_status in {"open", "connected", "ready"} or (connected_value is True and logged_in_value is True)
            status = "connected" if connected else (raw_status or "unknown")
            return {"ok": True, "connected": connected, "status": status}
        except requests.RequestException:
            raise HTTPException(502, "Could not reach Evolution Go. Check the backend URL and service health.")

    @app.post("/api/admin/whatsapp/configure-webhook")
    def admin_whatsapp_configure_webhook(u=Depends(admin_user)):
        base, key, url = api_base(), api_key(), webhook_url()
        if not base or not key:
            raise HTTPException(503, "Evolution Go API URL and instance token must be configured in the backend environment.")
        if not url:
            raise HTTPException(503, "Set BACKEND_URL and EVOLUTION_GO_WEBHOOK_SECRET (or configure JWT and Evolution Go instance token) in the backend environment.")
        try:
            response = requests.post(
                f"{base}/instance/connect",
                headers={"apikey": key, "Content-Type": "application/json"},
                json={"webhookUrl": url, "subscribe": ["MESSAGE"]},
                timeout=20,
            )
            if not response.ok:
                raise HTTPException(502, f"Evolution Go webhook setup returned HTTP {response.status_code}.")
            db.settings.update_one(
                {"key": "whatsapp_automation"},
                {
                    "$set": {"key": "whatsapp_automation", "webhook_configured_at": now()},
                    "$unset": {"webhook_url": ""},
                },
                upsert=True,
            )
            return {"ok": True, "configured_at": now().isoformat()}
        except requests.RequestException:
            raise HTTPException(502, "Could not configure the Evolution Go webhook. Check the service and instance token.")

    @app.post("/api/admin/whatsapp/test-message")
    def admin_whatsapp_test_message(x: WhatsAppTestIn, u=Depends(admin_user)):
        phone = normalize_mobile(x.phone)
        if not phone:
            raise HTTPException(400, "Enter a valid Indian mobile number.")
        if not api_base() or not api_key():
            raise HTTPException(503, "Evolution Go is not configured in the backend environment.")
        ok = send_text(phone, x.message.strip())
        if not ok:
            raise HTTPException(502, "Evolution Go did not accept the test message.")
        db.whatsapp_messages.insert_one({
            "phone": phone, "direction": "outbound", "message": x.message.strip()[:3900],
            "sent": True, "source": "admin_test", "created_at": now(),
        })
        return {"ok": True, "message": "Test message accepted by Evolution Go."}

    @app.post("/api/admin/whatsapp/retry-failed")
    def admin_whatsapp_retry_failed(limit: int = 100, u=Depends(admin_user)):
        limit = max(1, min(250, int(limit)))
        failed = list(db.whatsapp_inbound_messages.find({"status": {"$in": ["failed", "queue_failed"]}}).sort("received_at", 1).limit(limit))
        queued_count = 0
        for inbound in failed:
            retry_count = int(inbound.get("retry_count", 0) or 0) + 1
            db.whatsapp_inbound_messages.update_one(
                {"_id": inbound["_id"]},
                {"$set": {"status": "pending", "retry_count": retry_count, "updated_at": now()}},
            )
            if enqueue_job(
                "whatsapp_inbound", {"inbound_id": str(inbound["_id"])},
                dedupe_key=f"whatsapp-inbound-manual-retry:{inbound.get('message_id')}:{retry_count}",
            ):
                queued_count += 1
        return {"ok": True, "queued": queued_count}

    @app.get("/api/admin/whatsapp/messages")
    def admin_whatsapp_messages(limit: int = 100, u=Depends(admin_user)):
        limit = max(1, min(300, int(limit)))
        return [clean_doc(x) for x in db.whatsapp_messages.find({}).sort("created_at", -1).limit(limit)]

    @app.get("/api/admin/event-orders")
    def admin_event_orders(status: str = "all", limit: int = 500, u=Depends(admin_user)):
        limit = max(1, min(1000, int(limit)))
        query = {} if status == "all" else {"status": status}
        return [event_order_doc(x) for x in db.event_orders.find(query).sort("created_at", -1).limit(limit)]

    @app.post("/api/admin/event-orders")
    def admin_create_event_order(x: EventOrderIn, u=Depends(admin_user)):
        doc = create_event_record(x.dict(), source="admin")
        return event_order_doc(doc)

    @app.put("/api/admin/event-orders/{event_id}")
    def admin_update_event_order(event_id: str, payload: dict = Body(...), u=Depends(admin_user)):
        try:
            oid = __import__("bson").ObjectId(event_id)
        except Exception:
            raise HTTPException(400, "Invalid event order ID.")
        existing = db.event_orders.find_one({"_id": oid})
        if not existing:
            raise HTTPException(404, "Event order not found.")
        allowed = {
            "customer_name", "phone", "email", "event_type", "event_date",
            "guest_count", "event_address", "items", "notes", "status",
            "quoted_total", "advance_required", "advance_paid",
        }
        updates = {k: v for k, v in payload.items() if k in allowed}
        if "phone" in updates:
            updates["phone"] = normalize_mobile(updates["phone"])
            if not updates["phone"]:
                raise HTTPException(400, "Invalid phone number.")
        if "status" in updates:
            updates["status"] = str(updates["status"]).lower()
            if updates["status"] not in allowed_event_statuses:
                raise HTTPException(400, "Invalid event status.")
        for key in ("quoted_total", "advance_required", "advance_paid"):
            if key in updates:
                updates[key] = max(0.0, float(updates[key] or 0))
        total = float(updates.get("quoted_total", existing.get("quoted_total", 0)) or 0)
        paid = float(updates.get("advance_paid", existing.get("advance_paid", 0)) or 0)
        advance_required = float(updates.get("advance_required", existing.get("advance_required", 0)) or 0)
        if total > 0 and paid > total:
            raise HTTPException(400, "Advance paid cannot exceed the quoted total.")
        if total > 0 and advance_required > total:
            raise HTTPException(400, "Advance required cannot exceed the quoted total.")
        updates["balance_due"] = round(max(0.0, total - paid), 2)
        updates["payment_status"] = "paid" if total > 0 and paid >= total else ("partial" if paid > 0 else "pending")
        updates["updated_at"] = now()
        if updates.get("status") and updates["status"] != existing.get("status"):
            updates["status_history"] = existing.get("status_history", []) + [{"status": updates["status"], "at": now(), "by": u.get("email", "admin"), "source": "admin"}]
        db.event_orders.update_one({"_id": oid}, {"$set": updates})
        updated = db.event_orders.find_one({"_id": oid})
        if updates.get("status") and updated.get("phone"):
            message = f"Amma Home Foods event update {updated.get('event_number')}: {updated['status'].replace('_',' ').title()}. Reply to this message if you need help."
            sent = bool(send_text(updated["phone"], message))
            db.whatsapp_messages.insert_one({
                "phone": updated["phone"], "direction": "outbound", "message": message,
                "sent": sent, "source": "event_status", "event_order_id": updated["_id"], "created_at": now(),
            })
        return event_order_doc(updated)

    @app.post("/api/admin/event-orders/{event_id}/payment-link")
    def admin_event_payment_link(event_id: str, x: EventPaymentLinkIn, u=Depends(admin_user)):
        try:
            oid = __import__("bson").ObjectId(event_id)
        except Exception:
            raise HTTPException(400, "Invalid event order ID.")
        event = db.event_orders.find_one({"_id": oid})
        if not event:
            raise HTTPException(404, "Event order not found.")
        remaining = round(max(0.0, float(event.get("advance_required", 0) or 0) - float(event.get("advance_paid", 0) or 0)), 2)
        amount = round(float(x.amount if x.amount is not None else remaining), 2)
        if amount <= 0:
            raise HTTPException(400, "No advance balance remains.")
        if int(round(amount * 100)) > int(round(remaining * 100)):
            raise HTTPException(400, "Payment link amount cannot exceed the remaining advance.")
        if amount <= 0:
            raise HTTPException(400, "Set an advance amount before creating a payment link.")
        key_id, key_secret = os.getenv("RAZORPAY_KEY_ID", "").strip(), os.getenv("RAZORPAY_KEY_SECRET", "").strip()
        if not key_id or not key_secret:
            raise HTTPException(503, "Razorpay is not configured on the backend.")
        ref = "EVT-" + str(event["_id"])
        payload = {
            "amount": int(round(amount * 100)), "currency": "INR", "accept_partial": False,
            "reference_id": ref, "description": f"Amma Home Foods event advance {event.get('event_number','')}",
            "customer": {"name": event.get("customer_name") or "Customer", "contact": "+" + str(event.get("phone") or "")},
            "notify": {"sms": False, "email": False}, "reminder_enable": False,
            "notes": {"event_order_id": str(event["_id"]), "event_number": event.get("event_number", "")},
        }
        try:
            response = requests.post("https://api.razorpay.com/v1/payment_links", auth=(key_id, key_secret), json=payload, timeout=25)
            if not response.ok:
                raise HTTPException(502, "Razorpay could not create the event advance link.")
            link = response.json()
        except requests.RequestException:
            raise HTTPException(502, "Could not reach Razorpay.")
        db.event_orders.update_one({"_id": oid}, {"$set": {"advance_payment_link_id": link.get("id"), "advance_payment_link_url": link.get("short_url"), "advance_payment_link_amount": amount, "advance_payment_link_paid": False, "updated_at": now()}})
        message = f"Amma Home Foods — event advance payment for {event.get('event_number')}:\\nPay ₹{amount:,.2f} securely: {link.get('short_url')}"
        sent = bool(send_text(event["phone"], message))
        db.whatsapp_messages.insert_one({
            "phone": event["phone"], "direction": "outbound", "message": message,
            "sent": sent, "source": "event_payment_link", "event_order_id": event["_id"], "created_at": now(),
        })
        return {"ok": True, "sent": sent, "payment_link_url": link.get("short_url"), "payment_link_id": link.get("id")}

    @app.get("/api/bulk-orders/settings")
    def bulk_order_settings():
        row = db.settings.find_one({"key": "bulk_orders"}) or {}
        value = row.get("value") or {}
        return {"enabled": bool(value.get("enabled", True)), "minimum_quantity": max(1, int(value.get("minimum_quantity", 10) or 10))}

    @app.put("/api/admin/bulk-orders/settings")
    def admin_bulk_order_settings(payload: dict = Body(...), u=Depends(admin_user)):
        enabled = bool(payload.get("enabled", True))
        minimum = max(1, min(100000, int(payload.get("minimum_quantity", 10) or 10)))
        value = {"enabled": enabled, "minimum_quantity": minimum}
        db.settings.update_one({"key": "bulk_orders"}, {"$set": {"key": "bulk_orders", "value": value, "updated_at": now()}}, upsert=True)
        return value

    @app.post("/api/bulk-orders")
    def create_bulk_order(x: BulkOrderIn):
        settings = bulk_order_settings()
        if not settings["enabled"]:
            raise HTTPException(403, "Bulk enquiries are temporarily closed.")
        if not normalize_mobile(x.phone):
            raise HTTPException(400, "Enter a valid Indian mobile number.")
        if any(int(row.get("quantity", 0) or 0) < settings["minimum_quantity"] for row in x.products):
            raise HTTPException(400, f"Each bulk product must meet the minimum quantity of {settings['minimum_quantity']}.")
        event = create_event_record({
            "customer_name": x.name, "phone": x.phone, "email": x.email or "",
            "event_type": "Bulk / Function Order", "event_date": "",
            "guest_count": sum(max(1, int(row.get("quantity", 1) or 1)) for row in x.products),
            "event_address": x.city, "items": x.products, "notes": x.notes,
            "status": "new", "quoted_total": 0, "advance_required": 0, "advance_paid": 0,
        }, source="website_bulk_form")
        return {"ok": True, "event_number": event.get("event_number"), "message": "Enquiry received. Our team will contact you soon."}

    @app.post("/api/webhooks/evolution-go")
    async def evolution_go_webhook(request: Request):
        expected = webhook_token()
        supplied = request.query_params.get("token", "")
        if not expected or not supplied or not hmac.compare_digest(expected, supplied):
            raise HTTPException(401, "Invalid webhook token.")
        try:
            payload = await request.json()
            def safe_shape(value, depth=0):
                if depth >= 6:
                    return type(value).__name__
                if isinstance(value, dict):
                    return {
                        str(k): safe_shape(v, depth + 1)
                        for k, v in list(value.items())[:40]
                    }
                if isinstance(value, list):
                    return [safe_shape(value[0], depth + 1)] if value else []
                return type(value).__name__

            print(
                "EVOLUTION_GO_WEBHOOK_SHAPE",
                "event=", payload.get("event") or payload.get("type"),
                "shape=", safe_shape(payload)
            )
        except Exception:
            raise HTTPException(400, "Invalid webhook JSON.")
        parsed = parse_incoming(payload if isinstance(payload, dict) else {})
        if not parsed:
            return {"ok": True, "ignored": True}
        try:
            db.whatsapp_inbound_messages.insert_one({
                **parsed, "status": "pending", "received_at": now(), "updated_at": now(),
            })
        except __import__("pymongo").errors.DuplicateKeyError:
            pass
        except Exception:
            raise HTTPException(503, "Could not persist incoming WhatsApp message.")
        inbound = db.whatsapp_inbound_messages.find_one({"message_id": parsed["message_id"]})
        if inbound and inbound.get("status") == "processed":
            return {"ok": True, "duplicate": True}
        if inbound:
            if not db.whatsapp_messages.find_one({"provider_message_id": parsed["message_id"], "direction": "inbound"}):
                try:
                    db.whatsapp_messages.insert_one({
                        "phone": parsed["phone"], "direction": "inbound", "message": parsed["text"],
                        "sent": True, "source": "evolution_go_webhook", "provider_message_id": parsed["message_id"],
                        "created_at": now(),
                    })
                except __import__("pymongo").errors.DuplicateKeyError:
                    pass
            queued = enqueue_job(
                "whatsapp_inbound", {"inbound_id": str(inbound["_id"])},
                dedupe_key=f"whatsapp-inbound:{parsed['message_id']}",
            )
            if not queued:
                db.whatsapp_inbound_messages.update_one({"_id": inbound["_id"]}, {"$set": {"status": "queue_failed", "updated_at": now()}})
                raise HTTPException(503, "Incoming message could not be queued.")
        return {"ok": True, "queued": True}

    @app.post("/api/webhooks/razorpay-payment-link")
    async def razorpay_payment_link_webhook(request: Request):
        raw = await request.body()
        signature = request.headers.get("X-Razorpay-Signature")
        secret = os.getenv("RAZORPAY_WEBHOOK_SECRET", "").strip()
        expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest() if secret else ""
        if not expected or not signature or not hmac.compare_digest(expected, signature):
            raise HTTPException(401, "Invalid Razorpay webhook signature.")
        try:
            payload = await request.json()
        except Exception:
            raise HTTPException(400, "Invalid webhook JSON.")
        event_name = str(payload.get("event") or "")
        entities = payload.get("payload") or {}
        link = (entities.get("payment_link") or {}).get("entity") or {}
        if event_name != "payment_link.paid" or not link:
            return {"ok": True, "ignored": True}
        link_id = str(link.get("id") or "")
        amount_paid = int(link.get("amount_paid") or 0)
        notes = link.get("notes") or {}
        event_id = str(notes.get("event_order_id") or "")
        if event_id:
            try:
                event = db.event_orders.find_one({"_id": __import__("bson").ObjectId(event_id), "advance_payment_link_id": link_id})
            except Exception:
                event = None
            if event:
                expected_amount = int(round(float(event.get("advance_payment_link_amount", event.get("advance_required", 0)) or 0) * 100))
                if amount_paid != expected_amount:
                    return {"ok": False, "reason": "advance_amount_mismatch"}
                if event.get("advance_payment_link_paid") is True:
                    return {"ok": True, "duplicate": True}
                new_paid = float(event.get("advance_paid", 0) or 0) + amount_paid / 100
                total = float(event.get("quoted_total", 0) or 0)
                result = db.event_orders.update_one(
                    {"_id": event["_id"], "advance_payment_link_id": link_id, "advance_payment_link_paid": {"$ne": True}},
                    {"$set": {
                        "advance_paid": round(new_paid, 2), "balance_due": round(max(0, total-new_paid), 2),
                        "payment_status": "paid" if total > 0 and new_paid >= total else "partial",
                        "status": "confirmed", "advance_payment_link_paid": True, "updated_at": now(),
                    },
                     "$push": {
                        "payment_history": {
                            "amount": round(amount_paid / 100, 2),
                            "payment_link_id": link_id,
                            "at": now(),
                            "source": "razorpay_event_advance",
                        },
                        "status_history": {
                            "status": "confirmed",
                            "at": now(),
                            "source": "razorpay_event_advance",
                        },
                    }},
                )
                if result.modified_count:
                    send_text(event["phone"], f"Amma Home Foods — advance payment received for {event.get('event_number')}. Amount received: ₹{amount_paid/100:,.2f}. Balance: ₹{max(0,total-new_paid):,.2f}.")
                return {"ok": True, "event_order_paid": bool(result.modified_count), "duplicate": not bool(result.modified_count)}
        order = db.orders.find_one({"payment_link_id": link_id})
        if not order:
            return {"ok": True, "unmatched": True}
        expected_amount = int(round(float(order.get("total", 0) or 0) * 100))
        if amount_paid != expected_amount:
            return {"ok": False, "reason": "order_amount_mismatch"}
        result = db.orders.update_one(
            {"_id": order["_id"], "payment_status": {"$ne": "paid"}},
            {"$set": {"payment_status": "paid", "payment_verified_at": now(), "status": "confirmed", "updated_at": now()},
             "$push": {"status_history": {"status": "confirmed", "at": now(), "source": "razorpay_payment_link"}}},
        )
        if result.modified_count:
            enqueue_job("order_confirmation", {"order_id": str(order["_id"]), "email_kind": "order_confirmation"}, dedupe_key=f"order-confirmation:{order['_id']}")
            enqueue_job("admin_order_alert", {"order_id": str(order["_id"])}, dedupe_key=f"admin-order-alert:{order['_id']}")
        return {"ok": True, "order_paid": True}

    # Returned for the existing durable notification worker.
    return {
        "process_whatsapp_inbound_job": process_inbound_job,
        "process_event_admin_alert_job": process_event_alert_job,
    }
