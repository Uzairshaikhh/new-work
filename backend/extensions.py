"""
Amazing Groups - feature extensions.

Everything added on top of the original server.py lives here so the original
routes stay untouched:

  * Central customer customisation requests (public submit + admin management)
  * Popular Corporate Products homepage section (separate from Featured)
  * AI foundation: settings, usage logging, zero-cost safeguards
  * Gift concierge / recommendations (rule-based, optional free Gemini)
  * Marketing copy generator, business insights, enquiry assistant
  * Colour-based visual product search

ZERO-COST POLICY
  The only external AI provider supported is the Gemini Developer API, and
  only when ALL of these are true:
    - GEMINI_API_KEY is set in the environment,
    - an admin enabled it AND ticked "this key's project has no billing",
    - the configured model is not on the blocked list (Pro/Ultra/image),
    - today's request count is below the admin's daily cap,
    - the provider is not in a cooldown after a 429 / quota error.
  There is no paid fallback anywhere: when Gemini is unavailable every feature
  falls back to local rule-based logic, which costs nothing.
"""

import asyncio
import csv
import io
import json
import logging
import os
import re
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

logger = logging.getLogger("extensions")


def now_dt() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now_dt().isoformat()


# ---------------------------------------------------------------------------
# Small in-process rate limiter (Render runs a single instance; good enough to
# stop accidental double-submits and casual abuse without a paid service).
# ---------------------------------------------------------------------------

class RateLimiter:
    def __init__(self):
        self.hits = defaultdict(deque)

    def allow(self, key: str, limit: int, window_s: int) -> bool:
        q = self.hits[key]
        t = time.monotonic()
        while q and t - q[0] > window_s:
            q.popleft()
        if len(q) >= limit:
            return False
        q.append(t)
        if len(self.hits) > 20000:  # keep memory bounded
            self.hits.clear()
        return True


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit(request: Request, bucket: str, limit: int, window_s: int):
    if not limiter.allow(f"{bucket}:{client_ip(request)}", limit, window_s):
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a little and try again.")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

PRICE_RE = re.compile(r"(\d[\d,]*(?:\.\d+)?)")


def parse_price(value: Any) -> Optional[float]:
    """Return a numeric price from strings like '₹120' / 'Rs 95.50'; None if absent."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) if value > 0 else None
    m = PRICE_RE.search(str(value))
    if not m:
        return None
    try:
        v = float(m.group(1).replace(",", ""))
        return v if v > 0 else None
    except ValueError:
        return None


EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE_RE = re.compile(r"(?:\+?\d[\s-]?){8,}")
URL_RE = re.compile(r"https?://\S+")


def anonymise(text: str) -> str:
    """Strip emails, phone numbers and links before text leaves our server."""
    text = EMAIL_RE.sub("[email]", text or "")
    text = URL_RE.sub("[link]", text)
    text = PHONE_RE.sub("[phone]", text)
    return text[:1500]


def clean_str(v: Any, n: int) -> str:
    return str(v or "").strip()[:n]


def clean_design(d: Any) -> Dict[str, Any]:
    """Keep only the known, size-limited parts of a Personalisation Studio design."""
    if not isinstance(d, dict):
        return {}
    num = lambda x, lo, hi, dflt: (min(max(float(x), lo), hi) if isinstance(x, (int, float)) else dflt)
    pts = lambda c: ([[round(num(p[0], -1, 2, 0), 4), round(num(p[1], -1, 2, 0), 4)] for p in c]
                     if isinstance(c, list) and len(c) == 4 and all(isinstance(p, list) and len(p) == 2 for p in c) else [])
    views = []
    for v in (d.get("views") or [])[:6]:
        if not isinstance(v, dict):
            continue
        layers = []
        for l in (v.get("layers") or [])[:8]:
            if not isinstance(l, dict) or l.get("type") not in ("logo", "text"):
                continue
            layers.append({
                "type": l["type"], "text": clean_str(l.get("text"), 120), "font": clean_str(l.get("font"), 30),
                "bold": bool(l.get("bold")), "italic": bool(l.get("italic")), "align": clean_str(l.get("align"), 10),
                "color": clean_str(l.get("color"), 20), "effect": clean_str(l.get("effect"), 20),
                "opacity": round(num(l.get("opacity"), 0, 1, 1), 2), "corners": pts(l.get("corners")),
            })
        views.append({"label": clean_str(v.get("label"), 40), "image": clean_str(v.get("image"), 1000),
                      "colour": clean_str(v.get("colour"), 40), "layers": layers})
    return {"views": views, "product_colour": clean_str(d.get("product_colour"), 40)}


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

REQUEST_TYPES = {
    "personalisation": "Product Personalisation",
    "gift_box": "AI Gift Box",
    "branding": "Branding",
    "product_customization": "Product Customization",
    "visual_search": "Visual Search",
    "concierge": "AI Concierge",
    "custom_product": "Custom Product",
    "corporate_gifting": "Corporate Gifting",
}

STATUSES = [
    "NEW", "UNDER_REVIEW", "QUOTATION_SENT", "APPROVED",
    "IN_PRODUCTION", "COMPLETED", "REJECTED", "CANCELLED",
]

AI_FEATURES = {
    "concierge": "AI Gift Concierge",
    "giftbox": "Gift Box Designer",
    "branding": "Branding Studio",
    "visual_search": "Visual Product Search",
    "voice": "Voice Assistant",
    "multilingual": "Multilingual (Hindi / Marathi)",
    "calendar": "Corporate Gifting Calendar",
    "marketing": "AI Marketing",
    "analytics": "AI Business Insights",
    "image_processing": "Image Processing (Photo Studio)",
}

DEFAULT_AI_SETTINGS = {
    "key": "ai_settings",
    "global_enabled": True,
    "features": {k: True for k in AI_FEATURES},
    "gemini": {
        "enabled": False,
        "model": "",
        "daily_cap": 15,
        "free_tier_confirmed": False,
    },
}

# Model families reported to have no free tier (or to bill per image).
BLOCKED_MODEL_WORDS = ("pro", "ultra", "image", "imagen", "veo", "argon")
MODEL_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9.\-]{2,60}$")

POPULAR_DEFAULTS = {
    "key": "popular_corporate",
    "enabled": True,
    "heading": "Popular Corporate Products",
    "subtitle": "Explore our handpicked collection of premium corporate gifts and customised merchandise.",
    "product_ids": [],
    "max_items": 12,
}

UPLOAD_KINDS = {"logo", "reference", "mockup", "artwork"}
SVG_BLOCKED = re.compile(rb"<\s*script|<\s*foreignobject|<\s*iframe|<\s*embed|<\s*object|<!entity|<!doctype"
                         rb"|javascript:|data:text/html|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*[\"']\s*(?:https?:|//)", re.I)


def sniff_svg(data: bytes) -> bool:
    """Accept an SVG only if it is a plain drawing: no scripts, event handlers, embedded HTML or external links."""
    head = data[:2048].lstrip().lower()
    if not (head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in data[:4096].lower())):
        return False
    return not SVG_BLOCKED.search(data)
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def sniff_image(data: bytes) -> Optional[str]:
    """Identify PNG / JPEG / WEBP by magic bytes (never trust the filename)."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


# ---------------------------------------------------------------------------
# Keyword knowledge for the rule-based concierge (English / Hindi / Marathi)
# ---------------------------------------------------------------------------

OCCASIONS = {
    "Diwali": ["diwali", "deepavali", "दिवाली", "दीवाली", "दिवाळी", "deepawali"],
    "Christmas": ["christmas", "xmas", "क्रिसमस", "ख्रिसमस"],
    "New Year": ["new year", "newyear", "नया साल", "नए साल", "नववर्ष", "नवीन वर्ष"],
    "Eid": ["eid", "ईद", "ramzan", "ramadan"],
    "Holi": ["holi", "होली", "होळी"],
    "Raksha Bandhan": ["rakhi", "raksha bandhan", "राखी"],
    "Employee Birthday": ["birthday", "जन्मदिन", "वाढदिवस", "bday"],
    "Work Anniversary": ["anniversary", "सालगिरह", "वर्धापन"],
    "Employee Onboarding": ["onboarding", "joining", "welcome kit", "new joiner", "induction"],
    "Conference / Event": ["conference", "event", "expo", "seminar", "summit", "trade show", "exhibition", "कार्यक्रम"],
    "Client Appreciation": ["client", "customer appreciation", "dealer", "partner", "ग्राहक"],
    "Annual Celebration": ["annual day", "annual function", "foundation day", "celebration"],
    "Farewell / Retirement": ["farewell", "retirement", "विदाई"],
    "Awards / Recognition": ["award", "recognition", "reward", "trophy", "सम्मान"],
}

OCCASION_TERMS = {
    "Diwali": ["gift set", "hamper", "diary", "combo"],
    "Christmas": ["gift set", "mug", "hamper", "diary"],
    "New Year": ["diary", "calendar", "planner", "gift set"],
    "Eid": ["gift set", "hamper"],
    "Employee Birthday": ["mug", "bottle", "gift set"],
    "Work Anniversary": ["gift set", "pen", "wallet", "trophy"],
    "Employee Onboarding": ["diary", "pen", "bottle", "bag", "welcome"],
    "Conference / Event": ["pen", "bag", "keychain", "badge", "lanyard", "notebook"],
    "Client Appreciation": ["gift set", "pen", "wallet", "hamper", "premium"],
    "Awards / Recognition": ["trophy", "award", "memento"],
}

PRODUCT_TERMS = {
    "diary": ["diary", "diaries", "notebook", "planner", "डायरी", "डायऱ्या", "नोटबुक", "वही"],
    "bottle": ["bottle", "sipper", "flask", "बोतल", "बाटली", "thermos"],
    "pen": ["pen", "pens", "पेन", "कलम"],
    "bag": ["bag", "backpack", "laptop bag", "tote", "बैग", "बॅग", "पिशवी", "थैला"],
    "keychain": ["keychain", "key chain", "keyring", "चाबी"],
    "mug": ["mug", "cup", "मग", "कप"],
    "gift set": ["gift set", "combo", "set", "hamper", "kit", "गिफ्ट सेट"],
    "wallet": ["wallet", "purse", "card holder", "पर्स", "बटुआ", "पाकीट"],
    "t-shirt": ["t-shirt", "tshirt", "t shirt", "टी-शर्ट", "shirt"],
    "cap": ["cap", "टोपी"],
    "calendar": ["calendar", "कैलेंडर", "दिनदर्शिका"],
    "power bank": ["power bank", "powerbank", "पावर बैंक"],
    "speaker": ["speaker", "bluetooth"],
    "clock": ["clock", "घड़ी", "घड्याळ", "watch"],
    "trophy": ["trophy", "award", "memento", "ट्रॉफी"],
    "umbrella": ["umbrella", "छाता", "छत्री"],
    "lamp": ["lamp", "diya", "दीया", "पणती"],
    "coaster": ["coaster", "कोस्टर"],
    "opener": ["bottle opener", "opener"],
    "luggage tag": ["luggage tag", "bag tag", "tag belt"],
    "card holder": ["card holder", "visiting card", "business card"],
    "stand": ["mobile stand", "laptop stand", "phone stand"],
    "wrist band": ["wrist band", "wristband"],
    "lanyard": ["lanyard", "id card"],
    "badge": ["badge"],
    "eco": ["eco friendly", "eco-friendly", "eco", "bamboo", "jute", "recycled", "cork", "plantable"],
}

SET_RE = re.compile(r"\b\d+\s*in\s*1\b|gift\s*set|combo|\bkit\b|hamper")
GREETING_RE = re.compile(r"^\s*(hi+|hello+|hey+|namaste|namaskar|good\s+(morning|afternoon|evening)|नमस्ते|नमस्कार|हॅलो|हेलो)\b", re.I)


def is_set(name_l: str) -> bool:
    return bool(SET_RE.search(name_l))


def norm_name(n: str) -> str:
    return re.sub(r"\s+", " ", (n or "").strip().lower())

RECIPIENTS = {
    "employees": ["employee", "employees", "staff", "team", "कर्मचारी", "कर्मचारि", "स्टाफ", "टीम"],
    "clients": ["client", "clients", "customer", "customers", "dealer", "partners", "ग्राहक"],
    "executives": ["vip", "ceo", "director", "executive", "leadership", "management", "senior"],
    "students": ["student", "students", "विद्यार्थी", "छात्र"],
    "doctors": ["doctor", "doctors", "डॉक्टर"],
}

COLOURS = ["black", "blue", "navy", "red", "white", "brown", "green", "silver", "gold", "grey", "gray",
           "maroon", "pink", "yellow", "orange", "purple", "काला", "नीला", "लाल", "सफेद", "काळा", "निळा"]

QTY_UNITS = (r"employees|employee|people|persons|person|pcs|pieces|piece|units|nos|guests|clients|staff|members|"
             r"recipients|boxes|kits|sets|कर्मचारी|कर्मचारि|लोग|लोगों|जण|लोकांसाठी|लोक|नग|पीस")
QTY_RE = re.compile(r"(\d[\d,]*)\s*(?:k\b)?\s*(?:" + QTY_UNITS + r")", re.I)
QTY_FOR_RE = re.compile(r"\bfor\s+(\d[\d,]*)\b", re.I)
BUDGET_RE = re.compile(r"(?:₹|rs\.?|inr|rupees?|रु\.?|रुपये)\s*(\d[\d,]*)\s*(k\b)?", re.I)
BUDGET_RE2 = re.compile(r"(\d[\d,]*)\s*(k\b)?\s*(?:₹|rs\.?|inr|rupees?|/-|रुपये|रु)", re.I)
TOTAL_WORDS = ("total", "overall", "entire", "कुल", "एकूण")
PER_WORDS = ("per person", "per head", "each", "per piece", "per employee", "per unit", "per gift", "प्रति", "प्रत्येकी", "/person", "per")
CITY_RE = re.compile(r"(?:deliver(?:y|ed)?|ship(?:ped)?|send)\s+(?:to|in|at)\s+([A-Za-z][A-Za-z ]{2,30})", re.I)
DAYS_RE = re.compile(r"(?:in|within)\s+(\d{1,3})\s*(days|day|weeks|week|दिन|दिवस)", re.I)


def _num(s: str, k: Optional[str] = None) -> Optional[int]:
    try:
        v = int(s.replace(",", ""))
        return v * 1000 if k else v
    except (ValueError, AttributeError):
        return None


def parse_requirements(text: str) -> Dict[str, Any]:
    t = (text or "").strip()
    low = t.lower()
    req: Dict[str, Any] = {}

    m = QTY_RE.search(t)
    if m:
        req["quantity"] = _num(m.group(1), "k" if re.search(r"\d\s*k\b", m.group(0), re.I) else None)
    else:
        m = QTY_FOR_RE.search(t)
        if m and not re.search(r"(₹|rs|rupee)", t[m.end():m.end() + 8], re.I):
            req["quantity"] = _num(m.group(1))

    if "quantity" not in req:
        m = re.search(r"(?:make it|change (?:it )?to|increase (?:it )?to|reduce (?:it )?to|update to|now)\s+(\d[\d,]*)\s*(k\b)?", t, re.I)
        if m:
            req["quantity"] = _num(m.group(1), m.group(2))
    if "quantity" not in req:
        for m in re.finditer(r"(?<![₹\d.])(\d[\d,]*)\s*(k\b)?\s*([^\s\d₹,.]+)", t):
            word = m.group(3).lower()
            if len(word) >= 3 and any(w.startswith(word[:4]) for words in PRODUCT_TERMS.values() for w in words):
                req["quantity"] = _num(m.group(1), m.group(2))
                break

    m = BUDGET_RE.search(t) or BUDGET_RE2.search(t)
    if m:
        amount = _num(m.group(1), m.group(2))
        if amount:
            window = low[max(0, m.start() - 25): m.end() + 25]
            if any(w in window for w in TOTAL_WORDS):
                req["total_budget"] = amount
            else:
                req["budget_per_person"] = amount
    if req.get("total_budget") and req.get("quantity"):
        req["budget_per_person"] = round(req["total_budget"] / req["quantity"], 2)

    for name, words in OCCASIONS.items():
        if any(w in low for w in words):
            req["occasion"] = name
            break
    for name, words in RECIPIENTS.items():
        if any(re.search(r"(?<![a-z])" + re.escape(w) + r"(?![a-z])", low) for w in words):
            req["recipient"] = name
            break
    def said(w: str) -> bool:
        if not w.isascii():
            return w in low
        return re.search(r"(?<![a-z])" + re.escape(w) + r"(?:s|es)?(?![a-z])", low) is not None
    interests = [k for k, words in PRODUCT_TERMS.items() if any(said(w) for w in words)]
    if "opener" in interests and "bottle" in interests and "bottle opener" in low:
        interests.remove("bottle")  # "bottle opener" is one product
    if interests:
        req["interests"] = interests
    colours = [c for c in COLOURS if re.search(r"(?<![a-z])" + re.escape(c) + r"(?![a-z])", low)]
    if colours:
        req["colours"] = colours
    if any(w in low for w in ("logo", "brand", "branding", "print", "engrav", "custom", "लोगो", "नाम")):
        req["branding"] = True
    m = CITY_RE.search(t)
    if m:
        req["delivery_city"] = m.group(1).strip().title()
    m = DAYS_RE.search(t)
    if m:
        n = int(m.group(1))
        req["delivery_days"] = n * 7 if m.group(2).lower().startswith("week") else n
    if any(w in low for w in ("urgent", "asap", "जल्दी", "लवकर")):
        req["urgent"] = True
    if GREETING_RE.match(t) and len(t) < 40:
        req["greeting"] = True
    return req


# ---------------------------------------------------------------------------
# Multilingual reply templates (predefined - not machine translation)
# ---------------------------------------------------------------------------

T = {
    "en": {
        "found": "Here are {n} products from our catalogue that match your requirement",
        "none": "I couldn't find a close match in our catalogue for that. Try naming a product (e.g. diary, bottle, pen, bag) or share your requirement and our team will suggest options.",
        "qty": "for {q} recipients",
        "occasion": "for {o}",
        "price_note": "Prices for these products are shared on request, so I can't check them against your budget of ₹{b} per person — our team will quote within your budget.",
        "moq_note": "Minimum order quantities are shown on each product.",
        "branding": "All of these can be customised with your logo.",
        "combo": "Suggested combination",
        "cta": "Submit this as an enquiry to get a quote.",
        "hello": 'Hello! I can help you choose corporate gifts. Tell me the occasion, how many people, your budget per person, and any products you have in mind (e.g. diaries, bottles, pens, bags).',
        "unavailable": "We don't currently list {items} in our online catalogue. Our team can often source them for bulk orders — tap below to send this requirement and we'll get back to you.",
    },
    "hi": {
        "found": "आपकी ज़रूरत से मेल खाते हमारे कैटलॉग के {n} प्रोडक्ट",
        "none": "हमारे कैटलॉग में इसका सटीक मेल नहीं मिला। किसी प्रोडक्ट का नाम लिखें (जैसे डायरी, बोतल, पेन, बैग) या अपनी ज़रूरत भेजें, हमारी टीम विकल्प सुझाएगी।",
        "qty": "{q} लोगों के लिए",
        "occasion": "{o} के लिए",
        "price_note": "इन प्रोडक्ट्स की कीमत अनुरोध पर दी जाती है, इसलिए ₹{b} प्रति व्यक्ति के बजट से मिलान नहीं कर सकते — हमारी टीम आपके बजट में कोटेशन देगी।",
        "moq_note": "हर प्रोडक्ट पर न्यूनतम ऑर्डर मात्रा दिखाई गई है।",
        "branding": "इन सभी पर आपका लोगो लगाया जा सकता है।",
        "combo": "सुझाया गया कॉम्बो",
        "cta": "कोटेशन पाने के लिए इसे पूछताछ के रूप में भेजें।",
        "hello": 'नमस्ते! मैं कॉर्पोरेट गिफ्ट चुनने में आपकी मदद कर सकता हूँ। अवसर, कितने लोग, प्रति व्यक्ति बजट और कौन से प्रोडक्ट (जैसे डायरी, बोतल, पेन, बैग) चाहिए, बताइए।',
        "unavailable": 'हमारे ऑनलाइन कैटलॉग में अभी {items} उपलब्ध नहीं है। बल्क ऑर्डर के लिए हमारी टीम अक्सर इसे उपलब्ध करा सकती है — नीचे टैप करके अपनी ज़रूरत भेजें।',
    },
    "mr": {
        "found": "तुमच्या गरजेशी जुळणारी आमच्या कॅटलॉगमधील {n} उत्पादने",
        "none": "आमच्या कॅटलॉगमध्ये याच्याशी जुळणारे उत्पादन सापडले नाही. उत्पादनाचे नाव लिहा (उदा. डायरी, बाटली, पेन, बॅग) किंवा तुमची गरज पाठवा, आमची टीम पर्याय सुचवेल.",
        "qty": "{q} जणांसाठी",
        "occasion": "{o} साठी",
        "price_note": "या उत्पादनांच्या किमती विनंतीनुसार दिल्या जातात, त्यामुळे ₹{b} प्रति व्यक्ती बजेटशी तुलना करता येत नाही — आमची टीम तुमच्या बजेटमध्ये कोटेशन देईल.",
        "moq_note": "प्रत्येक उत्पादनावर किमान ऑर्डर संख्या दाखवली आहे.",
        "branding": "या सर्वांवर तुमचा लोगो लावता येतो.",
        "combo": "सुचवलेले कॉम्बो",
        "cta": "कोटेशनसाठी ही चौकशी पाठवा.",
        "hello": 'नमस्कार! कॉर्पोरेट गिफ्ट निवडण्यात मी मदत करू शकतो. प्रसंग, किती लोक, प्रति व्यक्ती बजेट आणि कोणती उत्पादने (उदा. डायरी, बाटली, पेन, बॅग) हवी आहेत ते सांगा.',
        "unavailable": 'आमच्या ऑनलाइन कॅटलॉगमध्ये सध्या {items} उपलब्ध नाही. बल्क ऑर्डरसाठी आमची टीम ते उपलब्ध करून देऊ शकते — खाली टॅप करून तुमची गरज पाठवा.',
    },
}


OCCASION_I18N = {
    "hi": {"Diwali": "दिवाली", "Christmas": "क्रिसमस", "New Year": "नया साल", "Eid": "ईद", "Holi": "होली",
           "Raksha Bandhan": "रक्षा बंधन", "Employee Birthday": "कर्मचारी जन्मदिन", "Work Anniversary": "कार्य वर्षगांठ",
           "Employee Onboarding": "नए कर्मचारियों", "Conference / Event": "कॉन्फ्रेंस / इवेंट",
           "Client Appreciation": "क्लाइंट सम्मान", "Annual Celebration": "वार्षिक समारोह",
           "Farewell / Retirement": "विदाई / सेवानिवृत्ति", "Awards / Recognition": "पुरस्कार / सम्मान"},
    "mr": {"Diwali": "दिवाळी", "Christmas": "ख्रिसमस", "New Year": "नवीन वर्ष", "Eid": "ईद", "Holi": "होळी",
           "Raksha Bandhan": "रक्षाबंधन", "Employee Birthday": "कर्मचारी वाढदिवस", "Work Anniversary": "कामाचा वर्धापन दिन",
           "Employee Onboarding": "नवीन कर्मचारी", "Conference / Event": "परिषद / कार्यक्रम",
           "Client Appreciation": "ग्राहक सन्मान", "Annual Celebration": "वार्षिक समारंभ",
           "Farewell / Retirement": "निरोप / निवृत्ती", "Awards / Recognition": "पुरस्कार / सन्मान"},
}


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class GiftBoxItem(BaseModel):
    product_id: str = Field(..., max_length=64)
    qty: int = Field(1, ge=1, le=100)


class CustomizationIn(BaseModel):
    request_type: str
    source: str = Field("", max_length=40)
    customer_name: str = Field(..., min_length=2, max_length=120)
    company: str = Field("", max_length=160)
    phone: str = Field(..., min_length=7, max_length=20)
    email: str = Field("", max_length=160)
    product_ids: List[str] = Field(default_factory=list, max_length=30)
    quantity: Optional[int] = Field(None, ge=1, le=1_000_000)
    recipients: Optional[int] = Field(None, ge=1, le=1_000_000)
    budget_per_person: Optional[float] = Field(None, ge=0, le=10_000_000)
    total_budget: Optional[float] = Field(None, ge=0, le=10_000_000_000)
    occasion: str = Field("", max_length=120)
    event_date: str = Field("", max_length=40)
    delivery_city: str = Field("", max_length=120)
    delivery_requirements: str = Field("", max_length=1000)
    colours: str = Field("", max_length=300)
    variations: str = Field("", max_length=500)
    branding_instructions: str = Field("", max_length=2000)
    branding: Dict[str, Any] = Field(default_factory=dict)
    packaging: str = Field("", max_length=120)
    gift_message: str = Field("", max_length=500)
    gift_box_items: List[GiftBoxItem] = Field(default_factory=list, max_length=20)
    logo_upload_id: str = Field("", max_length=64)
    reference_upload_id: str = Field("", max_length=64)
    mockup_upload_id: str = Field("", max_length=64)
    # Personalisation Studio: one finished preview per product view, the original artwork file,
    # the design settings (texts, fonts, colours, positions) and the customer's approval of the mockup.
    mockup_upload_ids: List[str] = Field(default_factory=list, max_length=6)
    artwork_upload_id: str = Field("", max_length=64)
    design: Dict[str, Any] = Field(default_factory=dict)
    design_approved: bool = False
    notes: str = Field("", max_length=3000)
    ai_summary: str = Field("", max_length=3000)
    ai_summary_consent: bool = False
    language: str = Field("en", max_length=5)
    client_token: str = Field(..., min_length=8, max_length=64)
    website: str = ""  # honeypot - real visitors never fill this

    @field_validator("request_type")
    @classmethod
    def _type_ok(cls, v):
        if v not in REQUEST_TYPES:
            raise ValueError("Unknown request type")
        return v

    @field_validator("phone")
    @classmethod
    def _phone_ok(cls, v):
        digits = re.sub(r"\D", "", v or "")
        if not 7 <= len(digits) <= 15:
            raise ValueError("Please enter a valid phone number")
        return v.strip()

    @field_validator("email")
    @classmethod
    def _email_ok(cls, v):
        v = (v or "").strip()
        if v and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v):
            raise ValueError("Please enter a valid email address")
        return v


class StatusPatch(BaseModel):
    status: Optional[str] = None
    archived: Optional[bool] = None
    quotation: Optional[Dict[str, Any]] = None
    note: str = Field("", max_length=500)


class NoteIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=3000)


class PopularIn(BaseModel):
    enabled: bool = True
    heading: str = Field("Popular Corporate Products", max_length=120)
    subtitle: str = Field("", max_length=300)
    product_ids: List[str] = Field(default_factory=list, max_length=60)
    max_items: int = Field(12, ge=1, le=40)


class GeminiSettingsIn(BaseModel):
    enabled: bool = False
    model: str = Field("", max_length=64)
    daily_cap: int = Field(15, ge=1, le=500)
    free_tier_confirmed: bool = False


class AISettingsIn(BaseModel):
    global_enabled: bool = True
    features: Dict[str, bool] = Field(default_factory=dict)
    gemini: GeminiSettingsIn = Field(default_factory=GeminiSettingsIn)


class ConciergeIn(BaseModel):
    message: str = Field(..., min_length=1, max_length=1000)
    language: str = Field("en", max_length=5)
    voice: bool = False
    history: List[str] = Field(default_factory=list, max_length=4)  # previous customer messages (context only)


class MarketingIn(BaseModel):
    product_id: str = Field("", max_length=64)
    channel: str = Field("instagram", max_length=30)
    occasion: str = Field("", max_length=60)
    tone: str = Field("professional", max_length=30)
    language: str = Field("en", max_length=5)
    use_ai: bool = True


class MarketingDraftIn(BaseModel):
    channel: str = Field(..., max_length=30)
    title: str = Field("", max_length=200)
    content: str = Field(..., min_length=1, max_length=5000)
    product_id: str = Field("", max_length=64)
    method: str = Field("template", max_length=30)
    status: str = Field("draft", max_length=20)


class InsightIn(BaseModel):
    question: str = Field(..., min_length=2, max_length=300)


class VisualSearchIn(BaseModel):
    hist: List[float] = Field(..., min_length=64, max_length=64)
    q: str = Field("", max_length=100)


class ColourIndexIn(BaseModel):
    items: List[Dict[str, Any]] = Field(..., max_length=200)


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------

def register(api_router: APIRouter, db, get_current_admin, put_object, public_product_filter, app_name: str,
             cloudinary_enabled: bool):

    GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "").strip()

    # ---------------- startup indexes ----------------
    async def ensure_indexes():
        await db.customer_customization_requests.create_index("id", unique=True)
        await db.customer_customization_requests.create_index("reference_id", unique=True)
        await db.customer_customization_requests.create_index("client_token", unique=True, sparse=True)
        await db.customer_customization_requests.create_index([("created_at", -1)])
        await db.customer_customization_requests.create_index("status")
        await db.customer_customization_requests.create_index("request_type")
        await db.customer_uploads.create_index("id", unique=True)
        await db.ai_usage_logs.create_index("created_at_dt", expireAfterSeconds=90 * 24 * 3600)
        await db.ai_usage_logs.create_index([("provider", 1), ("day", 1)])
        await db.ai_marketing_campaigns.create_index([("created_at", -1)])
        await db.product_colour_index.create_index("product_id", unique=True)

    # ---------------- settings helpers ----------------
    async def get_ai_settings() -> Dict[str, Any]:
        doc = await db.settings.find_one({"key": "ai_settings"}, {"_id": 0}) or {}
        out = json.loads(json.dumps(DEFAULT_AI_SETTINGS))
        out["global_enabled"] = doc.get("global_enabled", out["global_enabled"])
        out["features"].update({k: bool(v) for k, v in (doc.get("features") or {}).items() if k in AI_FEATURES})
        out["gemini"].update(doc.get("gemini") or {})
        return out

    async def feature_on(name: str) -> bool:
        s = await get_ai_settings()
        return bool(s["global_enabled"] and s["features"].get(name, False))

    async def require_feature(name: str):
        if not await feature_on(name):
            raise HTTPException(status_code=503, detail="This feature is currently switched off.")

    async def log_usage(feature: str, provider: str, ok: bool, error_type: str = "", model: str = ""):
        t = now_dt()
        try:
            await db.ai_usage_logs.insert_one({
                "feature": feature, "provider": provider, "model": model, "ok": ok,
                "error_type": error_type, "day": t.strftime("%Y-%m-%d"),
                "created_at": t.isoformat(), "created_at_dt": t,
            })
        except Exception:  # logging must never break a customer request
            logger.exception("usage log failed")

    # ---------------- Gemini (free tier only) ----------------
    def gemini_block_reason(s: Dict[str, Any]) -> Optional[str]:
        g = s["gemini"]
        if not s["global_enabled"]:
            return "AI globally disabled"
        if not g.get("enabled"):
            return "Gemini disabled in AI Control Centre"
        if not GEMINI_KEY:
            return "GEMINI_API_KEY not set on the server"
        if not g.get("free_tier_confirmed"):
            return "Free-tier (no billing) confirmation not ticked"
        model = (g.get("model") or "").lower()
        if not MODEL_NAME_RE.match(model):
            return "No valid model name configured"
        if any(w in model for w in BLOCKED_MODEL_WORDS):
            return "Model family has no free tier - blocked"
        return None

    async def gemini_generate(feature: str, prompt: str, json_mode: bool = False, force: bool = False,
                              image: Optional[Dict[str, str]] = None) -> Optional[str]:
        """Return generated text, or None when Gemini is unavailable for any reason.
        Never retries, never falls back to another (paid) model."""
        s = await get_ai_settings()
        if gemini_block_reason(s) and not force:
            return None
        g = s["gemini"]
        model = g["model"].lower()
        state = await db.settings.find_one({"key": "ai_provider_state"}, {"_id": 0}) or {}
        blocked_until = state.get("gemini_blocked_until")
        if blocked_until and blocked_until > now_iso() and not force:
            return None
        today = now_dt().strftime("%Y-%m-%d")
        used = await db.ai_usage_logs.count_documents({"provider": "gemini", "day": today})
        if used >= int(g.get("daily_cap") or 15):
            await log_usage(feature, "gemini", False, "daily_cap_reached", model)
            return None

        base_url = os.environ.get("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com").rstrip("/")  # override only for local testing
        url = f"{base_url}/v1beta/models/{model}:generateContent"
        gen_cfg = {"temperature": 0.4, "maxOutputTokens": 4096}  # room for "thinking" models + the answer
        if json_mode:
            gen_cfg["responseMimeType"] = "application/json"
        parts: List[Dict[str, Any]] = [{"text": prompt}]
        if image:
            parts.insert(0, {"inline_data": {"mime_type": image["mime_type"], "data": image["data"]}})
        body = {"contents": [{"parts": parts}], "generationConfig": gen_cfg}

        def _call():
            return requests.post(url, json=body, headers={"x-goog-api-key": GEMINI_KEY}, timeout=20)

        try:
            r = await asyncio.to_thread(_call)
        except Exception:
            await log_usage(feature, "gemini", False, "network_error", model)
            return None

        if r.status_code == 200:
            try:
                data = r.json()
                parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
                text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
                if not text.strip():
                    raise ValueError("empty")
            except Exception:
                await log_usage(feature, "gemini", False, "bad_response", model)
                return None
            await log_usage(feature, "gemini", True, "", model)
            await db.settings.update_one({"key": "ai_provider_state"},
                                         {"$set": {"key": "ai_provider_state", "gemini_last_success": now_iso()}},
                                         upsert=True)
            return text

        # Errors: stop using the provider for a while - never retry in a loop.
        body_txt = (r.text or "")[:400].lower()
        if r.status_code == 429:
            kind = "quota_exhausted" if ("quota" in body_txt and "day" in body_txt) or "exhaust" in body_txt else "rate_limit"
            cool = timedelta(hours=6) if kind == "quota_exhausted" else timedelta(minutes=2)
        elif r.status_code in (401, 403):
            kind, cool = "auth_or_billing_error", timedelta(days=365)  # until an admin re-saves settings
        elif r.status_code == 404:
            kind, cool = "model_not_found", timedelta(days=365)
        else:
            kind, cool = f"http_{r.status_code}", timedelta(minutes=5)
        await log_usage(feature, "gemini", False, kind, model)
        await db.settings.update_one(
            {"key": "ai_provider_state"},
            {"$set": {"key": "ai_provider_state", "gemini_blocked_until": (now_dt() + cool).isoformat(),
                      "gemini_last_failure": now_iso(), "gemini_last_error": kind}},
            upsert=True)
        logger.warning("Gemini unavailable (%s); using local fallback", kind)
        return None

    def extract_json(text: str) -> Optional[Any]:
        if not text:
            return None
        m = re.search(r"\{.*\}|\[.*\]", text, re.S)
        if not m:
            return None
        try:
            return json.loads(m.group(0))
        except Exception:
            return None

    # ---------------- AI: find where a logo goes on a product photo ----------------
    def _sized_image_url(url: str) -> str:
        if "res.cloudinary.com" in url and "/upload/" in url and not re.search(r"/upload/[a-z]_", url):
            return url.replace("/upload/", "/upload/f_jpg,q_80,w_1000/")
        return url

    async def detect_logo_area(image_url: str) -> Optional[Dict[str, Any]]:
        """Ask Gemini (free tier, vision input) for the printable area on a catalogue photo.
        Returns corners as 0-1 fractions of the square preview canvas, or None."""
        import base64
        if not image_url.startswith("http"):
            return None

        def _fetch():
            return requests.get(_sized_image_url(image_url), timeout=20)

        try:
            r = await asyncio.to_thread(_fetch)
        except Exception:
            return None
        ctype = r.headers.get("content-type", "").split(";")[0]
        if r.status_code != 200 or not ctype.startswith("image/") or len(r.content) > 4_000_000:
            return None
        prompt = (
            "This is a product photo from a corporate gift catalogue. Find the single best area where a customer's "
            "company logo would be printed on the MAIN product (e.g. a diary cover, the front of a bottle body, a pen "
            "barrel, a bag's front panel, a mug's side). If the photo shows placeholder text such as 'Your Logo', "
            "use that placeholder's location. Ignore any 'Amazing Groups' watermark. The area must lie fully on the "
            "product surface. Return ONLY JSON: {\"box_2d\": [ymin, xmin, ymax, xmax], \"surface\": \"short description\", "
            "\"finish\": one of [\"print\",\"engrave_dark\",\"engrave_light\",\"emboss\",\"foil_gold\"]} "
            "with coordinates normalised to 0-1000. If there is no clear product surface, return {\"box_2d\": null}."
        )
        out = await gemini_generate("logo_area_ai", prompt, json_mode=True,
                                    image={"mime_type": ctype, "data": base64.b64encode(r.content).decode()})
        data = extract_json(out or "")
        box = data.get("box_2d") if isinstance(data, dict) else None
        if not (isinstance(box, list) and len(box) == 4):
            return None
        try:
            ymin, xmin, ymax, xmax = [min(max(float(v), 0), 1000) / 1000 for v in box]
        except (TypeError, ValueError):
            return None
        if xmax - xmin < 0.02 or ymax - ymin < 0.01:
            return None
        # photo is drawn contain-fit inside a square canvas: convert image fractions -> canvas fractions
        iw, ih = _image_size(r.content)
        if not iw or not ih:
            iw = ih = 1
        sc = min(1 / iw, 1 / ih)
        ox, oy = (1 - iw * sc) / 2, (1 - ih * sc) / 2
        fx = lambda x: round(ox + x * iw * sc, 4)  # noqa: E731
        fy = lambda y: round(oy + y * ih * sc, 4)  # noqa: E731
        finish = data.get("finish") if data.get("finish") in ("print", "engrave_dark", "engrave_light", "emboss", "foil_gold") else "print"
        return {"image": image_url, "effect": finish, "ai_suggested": True, "surface": clean_str(data.get("surface"), 80),
                "corners": [[fx(xmin), fy(ymin)], [fx(xmax), fy(ymin)], [fx(xmax), fy(ymax)], [fx(xmin), fy(ymax)]]}

    def _image_size(b: bytes):
        """Width/height from JPEG/PNG/WEBP headers (no image library needed)."""
        import struct
        try:
            if b[:8] == b"\x89PNG\r\n\x1a\n":
                return struct.unpack(">II", b[16:24])
            if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
                if b[12:16] == b"VP8X":
                    return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
                if b[12:16] == b"VP8 ":
                    w, h = struct.unpack("<HH", b[26:30]); return w & 0x3FFF, h & 0x3FFF
                if b[12:16] == b"VP8L":
                    bits = int.from_bytes(b[21:25], "little"); return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
            if b[:2] == b"\xff\xd8":
                i = 2
                while i < len(b) - 9:
                    if b[i] != 0xFF:
                        i += 1; continue
                    marker = b[i + 1]
                    if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                        h, w = struct.unpack(">HH", b[i + 5:i + 9]); return w, h
                    i += 2 + int.from_bytes(b[i + 2:i + 4], "big")
        except Exception:
            pass
        return 0, 0

    @api_router.get("/ai/logo-area/{product_id}")
    async def public_logo_area(product_id: str, request: Request):
        """Saved logo area for a product. If none is saved yet and free Gemini is available, detect it ONCE
        and save it, so every later customer gets it instantly with no further AI usage."""
        await require_feature("branding")
        p = await db.products.find_one({"id": product_id}, {"_id": 0, "image_url": 1, "branding_area": 1, "branding_area_checked": 1, "status": 1})
        if not p or p.get("status") == "inactive":
            raise HTTPException(status_code=404, detail="Product not found")
        if p.get("branding_area"):
            return {"area": p["branding_area"], "source": "saved"}
        s = await get_ai_settings()
        if gemini_block_reason(s) is not None or p.get("branding_area_checked"):
            return {"area": None, "source": "none"}
        rate_limit(request, "logo_area_ai", 10, 3600)
        area = await detect_logo_area(p.get("image_url") or "")
        if area:
            await db.products.update_one({"id": product_id}, {"$set": {"branding_area": area}})
            return {"area": area, "source": "ai"}
        # remember a failed attempt only when Gemini actually answered (not on quota/network errors)
        last = await db.ai_usage_logs.find_one({"feature": "logo_area_ai"}, {"_id": 0, "ok": 1}, sort=[("created_at", -1)])
        if last and last.get("ok"):
            await db.products.update_one({"id": product_id}, {"$set": {"branding_area_checked": now_iso()}})
        return {"area": None, "source": "none"}

    @api_router.post("/admin/ai/detect-logo-area")
    async def admin_detect_logo_area(payload: Dict[str, Any], admin=Depends(get_current_admin)):
        image = clean_str(payload.get("image"), 1000)
        s = await get_ai_settings()
        reason = gemini_block_reason(s)
        if reason:
            raise HTTPException(status_code=400, detail=f"AI detection needs Gemini: {reason}.")
        area = await detect_logo_area(image)
        if not area:
            raise HTTPException(status_code=422, detail="AI couldn't find a clear logo area on this photo (or the daily limit is reached). Place it manually.")
        return area

    # ---------------- catalogue cache (for recommendations) ----------------
    cache = {"at": 0.0, "products": [], "cats": {}}

    async def catalogue():
        if time.monotonic() - cache["at"] < 300 and cache["products"]:
            return cache["products"], cache["cats"]
        cats = {c["id"]: c.get("name", "") for c in await db.categories.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
        subs = {c["id"]: c.get("name", "") for c in await db.subcategories.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(5000)}
        q = await public_product_filter()
        prods = await db.products.find(q, {"_id": 0, "id": 1, "name": 1, "description": 1, "category_id": 1,
                                           "subcategory_id": 1, "image_url": 1, "price": 1, "moq": 1,
                                           "bulk_pricing": 1, "featured": 1, "badge": 1}).to_list(10000)
        for p in prods:
            p["_cat"] = cats.get(p.get("category_id"), "")
            p["_sub"] = subs.get(p.get("subcategory_id"), "")
            p["_name_l"] = (p.get("name") or "").lower()
            p["_desc_l"] = (p.get("description") or "").lower()
            p["_cat_l"] = (p["_cat"] + " " + p["_sub"]).lower()
            p["_catname_l"] = p["_cat"].lower()
            p["_sub_l"] = p["_sub"].lower()
        cache.update(at=time.monotonic(), products=prods, cats=cats)
        return prods, cats

    def public_card(p: Dict[str, Any]) -> Dict[str, Any]:
        return {k: p.get(k) for k in ("id", "name", "description", "image_url", "price", "moq", "bulk_pricing",
                                      "featured", "badge", "category_id", "subcategory_id")} | {"category_name": p.get("_cat", "")}

    # Words that identify a product IN THE CATALOGUE can differ from words customers type:
    # "cap" in a product name is usually a pen cap, so only real headwear counts.
    CATALOGUE_TERMS = {"cap": ["baseball cap", "sports cap", "printed cap", "caps", "topi"]}

    def interest_terms(k: str) -> List[str]:
        if k == "gift set":
            return ["gift set", "combo", " in 1", "hamper", "kit"]
        return [w.lower() for w in CATALOGUE_TERMS.get(k, PRODUCT_TERMS.get(k, [k]))]

    term_re_cache: Dict[str, Any] = {}

    def term_in(term: str, text: str) -> bool:
        """Whole-word match for English terms ("pen" must not match "opener"); plain substring for Indic scripts."""
        if not term.isascii():
            return term in text
        rx = term_re_cache.get(term)
        if rx is None:
            rx = term_re_cache[term] = re.compile(r"(?<![a-z])" + re.escape(term) + r"(?:s|es)?(?![a-z])")
        return bool(rx.search(text))

    def group_text(p: Dict[str, Any]) -> str:
        return p["_sub_l"] or p["_catname_l"]

    def matches_interest(p: Dict[str, Any], k: str) -> bool:
        if k == "gift set":
            return is_set(p["_name_l"]) or "gift set" in p["_cat_l"]
        return any(term_in(t, p["_name_l"]) or term_in(t, group_text(p)) for t in interest_terms(k))

    def in_category_of(p: Dict[str, Any], k: str) -> bool:
        return k != "gift set" and any(term_in(t, group_text(p)) for t in interest_terms(k))

    def recommend(req: Dict[str, Any], free_text: str, limit: int = 6):
        """Returns (picks, candidates, unavailable_interests). Only products that match what
        the customer asked for are considered; nothing unrelated is padded in."""
        prods = catalogue_sync["products"]
        interests = req.get("interests", [])
        available = [k for k in interests if any(matches_interest(p, k) for p in prods)]
        unavailable = [k for k in interests if k not in available]
        if interests and not available:
            return [], [], unavailable
        pool = [p for p in prods if any(matches_interest(p, k) for k in available)] if available else prods

        occasion_terms = OCCASION_TERMS.get(req.get("occasion", ""), [])
        recipient_terms = {"employees": ["bottle", "diary", "bag", "mug"],
                           "clients": ["gift set", "pen", "wallet", "premium"],
                           "executives": ["premium", "gift set", "wallet", "pen"],
                           "doctors": ["diary", "pen", "gift set"],
                           "students": ["pen", "diary", "bottle", "bag"]}.get(req.get("recipient", ""), [])
        stop = {"need", "want", "gift", "gifts", "corporate", "for", "with", "the", "and", "per", "person", "our",
                "within", "under", "budget", "employees", "people", "company", "some", "please", "suggest", "best",
                "logo", "branding", "custom", "customised", "customized", "printing", "print", "pieces", "pcs"}
        words = [w for w in re.findall(r"[a-z]{3,}", free_text.lower()) if w not in stop][:8]
        single_item = len(available) == 1 and available[0] != "gift set"

        scored = []
        for p in pool:
            score, why = 0.0, []
            hit = [k for k in available if matches_interest(p, k)]
            if hit:
                score += 6 + 5 * (len(hit) - 1)  # sets containing ALL requested items rank higher
                why += hit
                if any(in_category_of(p, k) for k in hit):
                    score += 3  # e.g. a product in "Pens & Writing" for a pen request
            if single_item and is_set(p["_name_l"]):
                score -= 4  # "keychain" should show keychains before gift sets that include one
            for t in occasion_terms:
                if term_in(t, p["_name_l"]) or term_in(t, p["_cat_l"]):
                    score += 2.5; why.append(f"popular for {req['occasion']}")
                    break
            for t in recipient_terms:
                if term_in(t, p["_name_l"]) or term_in(t, p["_cat_l"]):
                    score += 1.5; why.append(f"suits {req['recipient']}")
                    break
            for w in words:
                if term_in(w, p["_name_l"]):
                    score += 2
                elif term_in(w, p["_desc_l"]):
                    score += 0.5
            for c in req.get("colours", []):
                if c in p["_name_l"] or c in p["_desc_l"]:
                    score += 1; why.append(f"{c} option")
            qty = req.get("quantity")
            moq = p.get("moq") or 1
            if qty and moq > qty:
                score -= 5
            price = parse_price(p.get("price"))
            bpp = req.get("budget_per_person")
            if price and bpp and price > bpp:
                score -= 8
            if p.get("featured"):
                score += 0.5
            if score > 1 or (available and hit):
                scored.append((score, p, why))
        scored.sort(key=lambda x: -x[0])

        # de-duplicate identical product names, then keep variety (max 2 per subcategory)
        seen_names, unique = set(), []
        for item in scored:
            n = norm_name(item[1].get("name"))
            if n in seen_names:
                continue
            seen_names.add(n)
            unique.append(item)
        picked, per_group = [], defaultdict(int)
        for score, p, why in unique:
            g = p.get("subcategory_id") or p.get("category_id")
            if per_group[g] >= 2:
                continue
            per_group[g] += 1
            picked.append((p, why))
            if len(picked) >= limit:
                break
        if len(picked) < limit:  # not enough variety: fill with the next best matches
            ids = {p["id"] for p, _ in picked}
            for score, p, why in unique:
                if p["id"] not in ids:
                    picked.append((p, why)); ids.add(p["id"])
                    if len(picked) >= limit:
                        break
        return picked, [p for _, p, _ in unique[:30]], unavailable

    catalogue_sync: Dict[str, Any] = {"products": []}

    def reasons_text(p, why, req):
        parts = []
        uniq = []
        for w in why:
            # skip duplicates and plural forms of a word already listed (pen / pens)
            if w not in uniq and w.rstrip("s") not in uniq and w + "s" not in uniq:
                uniq.append(w)
        if uniq:
            parts.append("Matches: " + ", ".join(uniq[:3]))
        moq = p.get("moq") or 1
        if req.get("quantity") and moq <= req["quantity"]:
            parts.append(f"MOQ {moq} fits your quantity")
        elif moq > 1:
            parts.append(f"MOQ {moq}")
        price = parse_price(p.get("price"))
        if price and req.get("budget_per_person"):
            parts.append("within budget" if price <= req["budget_per_person"] else "above budget")
        return "; ".join(parts)

    def combos(picks):
        groups, seen = [], set()
        for p, _ in picks:
            g = p.get("subcategory_id") or p.get("category_id")
            if g not in seen:
                seen.add(g)
                groups.append(p)
        if len(groups) >= 2:
            return [{"items": [{"id": p["id"], "name": p["name"]} for p in groups[:3]]}]
        return []

    # =======================================================================
    # PUBLIC: AI config
    # =======================================================================

    @api_router.get("/ai/config")
    async def ai_config():
        s = await get_ai_settings()
        enabled = {k: bool(s["global_enabled"] and v) for k, v in s["features"].items()}
        return {"features": enabled, "gemini_active": gemini_block_reason(s) is None}

    # =======================================================================
    # PUBLIC: Concierge (rule-based, optionally phrased by free Gemini)
    # =======================================================================

    @api_router.post("/ai/concierge")
    async def concierge(payload: ConciergeIn, request: Request):
        await require_feature("concierge")
        rate_limit(request, "concierge", 30, 600)
        lang = payload.language if payload.language in T else "en"
        if lang != "en" and not await feature_on("multilingual"):
            lang = "en"
        prods, _ = await catalogue()
        catalogue_sync["products"] = prods
        history = [clean_str(h, 300) for h in payload.history[-3:] if h]
        # Use earlier messages too, so "make it 200" or "with logo" refines the previous request
        context_text = " ".join(history + [payload.message])
        req = parse_requirements(context_text)
        latest = parse_requirements(payload.message)
        for k, val in latest.items():  # anything stated in the newest message overrides earlier messages
            if k == "interests":
                continue
            req[k] = val
        if "total_budget" in latest and "budget_per_person" not in latest:
            req.pop("budget_per_person", None)
        if latest.get("interests"):
            adding = re.search(r"\b(add|also|plus|along with|as well)\b|और|भी|आणि|पण", payload.message, re.I)
            if adding and history:
                prev = parse_requirements(" ".join(history)).get("interests", [])
                req["interests"] = list(dict.fromkeys(prev + latest["interests"]))
            else:
                req["interests"] = latest["interests"]  # a new product request replaces the old one
        req.pop("greeting", None)
        if latest.get("greeting") and len(latest) == 1:
            req = {"greeting": True}
        tr = T[lang]

        picks, candidates, unavailable = ([], [], []) if req.get("greeting") else recommend(req, context_text)
        results = [{**public_card(p), "reason": reasons_text(p, why, req)} for p, why in picks]
        method, ai_note, reply = "rule-based", "", ""

        s = await get_ai_settings()
        if gemini_block_reason(s) is None and not req.get("greeting"):
            pool = candidates or []
            cand_lines = "\n".join(
                f'{c["id"]} | {c["name"]} | {c.get("_cat", "")} / {c.get("_sub", "")} | MOQ {c.get("moq") or 1} | '
                f'price: {c.get("price") or "on request"}'
                for c in pool[:30])
            language_name = {"en": "English", "hi": "Hindi", "mr": "Marathi"}[lang]
            categories = ", ".join(sorted({p.get("_cat", "") for p in prods if p.get("_cat")}))
            prompt = (
                "You are the gifting assistant for Amazing Groups, a corporate gift manufacturer/supplier in Mumbai, India.\n"
                f"Product categories we sell: {categories}.\n"
                + (f"Earlier customer messages: {anonymise(' | '.join(history))}\n" if history else "")
                + f"Latest customer message: {anonymise(payload.message)}\n"
                + (f"Items the customer asked for that we do NOT list: {', '.join(unavailable)}. Say so honestly and suggest sending the requirement to our team.\n" if unavailable else "")
                + "Candidate products from our catalogue (id | name | category | MOQ | price):\n"
                + (cand_lines or "(no matching products)") + "\n"
                "Rules: recommend ONLY ids from the candidate list (0-6 of them), best match first. Never invent products, "
                "prices, stock or delivery times; prices are given on request by our team. Mention MOQ when the quantity is "
                "below it. Explain briefly why each fits (occasion, recipients, budget, branding). If the requirement is "
                f"unclear, ask one short follow-up question. Reply in {language_name}, friendly and concise (2-4 sentences).\n"
                'Return ONLY JSON: {"reply": "...", "picks": [{"id": "...", "reason": "max 12 words"}]}'
            )
            data = extract_json(await gemini_generate("concierge", prompt, json_mode=True) or "")
            if isinstance(data, dict) and isinstance(data.get("reply"), str) and data["reply"].strip():
                by_id = {c["id"]: c for c in pool}
                ai_results, seen = [], set()
                for pick in (data.get("picks") or [])[:6]:
                    c = by_id.get(str(pick.get("id")))
                    if c and norm_name(c["name"]) not in seen:  # only real catalogue items, no duplicates
                        seen.add(norm_name(c["name"]))
                        ai_results.append({**public_card(c), "reason": clean_str(pick.get("reason"), 160)})
                results = ai_results or results
                reply = clean_str(data["reply"], 900)
                method = "gemini"
            else:
                ai_note = "AI assistance is temporarily unavailable, so these suggestions come from our catalogue rules."

        if not reply:
            if req.get("greeting"):
                reply = tr["hello"]
            elif unavailable and not results:
                reply = tr["unavailable"].format(items=", ".join(unavailable))
            elif results:
                bits = [tr["found"].format(n=len(results))]
                if req.get("quantity"):
                    bits.append(tr["qty"].format(q=req["quantity"]))
                if req.get("occasion"):
                    bits.append(tr["occasion"].format(o=OCCASION_I18N.get(lang, {}).get(req["occasion"], req["occasion"])))
                reply = " ".join(bits) + "."
                if unavailable:
                    reply += " " + tr["unavailable"].format(items=", ".join(unavailable))
                if req.get("budget_per_person") and not any(parse_price(r.get("price")) for r in results):
                    reply += " " + tr["price_note"].format(b=int(req["budget_per_person"]))
                reply += " " + tr["moq_note"]
                if req.get("branding"):
                    reply += " " + tr["branding"]
                reply += " " + tr["cta"]
            else:
                reply = tr["none"]

        await log_usage("voice" if payload.voice else "concierge", "gemini" if method == "gemini" else "local", True)
        return {
            "reply": reply,
            "requirements": req,
            "products": results,
            "unavailable": unavailable,
            "can_request": bool(results or unavailable),
            "combos": combos([(r, []) for r in results]) if len(results) > 1 else [],
            "method": method,
            "ai_note": ai_note,
            "language": lang,
        }

    # Recommendations for a product page / gift box ("similar items")
    @api_router.get("/ai/recommendations")
    async def recommendations(product_id: str = "", q: str = "", limit: int = 8):
        prods, _ = await catalogue()
        catalogue_sync["products"] = prods
        base = next((p for p in prods if p["id"] == product_id), None)
        text = q
        if base:
            text = f'{base["name"]} {base.get("_sub", "")}'
        req = parse_requirements(text)
        picks, _, _ = recommend(req, text, limit=min(max(limit, 1), 12) + 1)
        out = [{**public_card(p), "reason": reasons_text(p, why, req)} for p, why in picks if p["id"] != product_id]
        await log_usage("recommendations", "local", True)
        return {"products": out[:limit], "method": "rule-based"}

    # =======================================================================
    # PUBLIC: Visual (colour) search
    # =======================================================================

    colour_cache = {"at": 0.0, "rows": []}

    @api_router.post("/ai/visual-search")
    async def visual_search(payload: VisualSearchIn, request: Request):
        await require_feature("visual_search")
        rate_limit(request, "visual", 30, 600)
        if time.monotonic() - colour_cache["at"] > 300 or not colour_cache["rows"]:
            colour_cache["rows"] = await db.product_colour_index.find({}, {"_id": 0}).to_list(20000)
            colour_cache["at"] = time.monotonic()
        rows = colour_cache["rows"]
        if not rows:
            return {"products": [], "indexed": 0, "method": "colour-match",
                    "message": "Visual search index has not been built yet."}
        total = sum(payload.hist) or 1.0
        h = [v / total for v in payload.hist]
        prods, _ = await catalogue()
        by_id = {p["id"]: p for p in prods}
        qwords = [w for w in re.findall(r"\w{3,}", payload.q.lower())]
        scored = []
        for r in rows:
            p = by_id.get(r["product_id"])
            if not p:
                continue
            sim = sum(min(a, b) for a, b in zip(h, r["hist"]))
            if qwords and any(w in p["_name_l"] or w in p["_cat_l"] for w in qwords):
                sim += 0.25
            scored.append((sim, p))
        scored.sort(key=lambda x: -x[0])
        await log_usage("visual_search", "local", True)
        return {
            "products": [{**public_card(p), "similarity": round(min(s, 1.0) * 100)} for s, p in scored[:12]],
            "indexed": len(rows),
            "method": "colour-match",
        }

    @api_router.get("/admin/ai/colour-index")
    async def colour_index_status(admin=Depends(get_current_admin)):
        q = await public_product_filter()
        total = await db.products.count_documents(q)
        indexed_ids = await db.product_colour_index.distinct("product_id")
        missing = await db.products.find({**q, "id": {"$nin": indexed_ids}} if "$and" not in q else
                                         {"$and": [q, {"id": {"$nin": indexed_ids}}]},
                                         {"_id": 0, "id": 1, "image_url": 1}).to_list(10000)
        return {"total": total, "indexed": len(indexed_ids), "missing": missing}

    @api_router.post("/admin/ai/colour-index")
    async def colour_index_save(payload: ColourIndexIn, admin=Depends(get_current_admin)):
        saved = 0
        for it in payload.items:
            pid = clean_str(it.get("product_id"), 64)
            hist = it.get("hist")
            if not pid or not isinstance(hist, list) or len(hist) != 64:
                continue
            try:
                hist = [float(x) for x in hist]
            except (TypeError, ValueError):
                continue
            await db.product_colour_index.update_one(
                {"product_id": pid}, {"$set": {"product_id": pid, "hist": hist, "updated_at": now_iso()}}, upsert=True)
            saved += 1
        colour_cache["rows"] = []
        await log_usage("visual_search_index", "local", True)
        return {"saved": saved}

    # =======================================================================
    # PUBLIC: customer uploads (private Cloudinary assets)
    # =======================================================================

    @api_router.post("/customization/upload")
    async def customer_upload(request: Request, file: UploadFile = File(...), kind: str = Form("logo")):
        rate_limit(request, "cust_upload", 20, 3600)
        if kind not in UPLOAD_KINDS:
            raise HTTPException(status_code=400, detail="Invalid upload type")
        data = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File is too large (max 5 MB).")
        ctype = sniff_image(data)
        if not ctype and kind in ("logo", "artwork") and sniff_svg(data):
            ctype = "image/svg+xml"
        if not ctype:
            raise HTTPException(status_code=415, detail="Please upload a PNG, JPG, WEBP or a plain SVG image.")
        uid = str(uuid.uuid4())
        ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg"}[ctype]
        result = await put_object(f"{app_name}/customer-uploads/{uid}", data, ctype, private=True)
        await db.customer_uploads.insert_one({
            "id": uid, "public_id": result["path"], "kind": kind, "content_type": ctype, "ext": ext,
            "size": len(data), "attached_to": None, "created_at": now_iso(),
        })
        return {"upload_id": uid}

    # =======================================================================
    # PUBLIC: submit a customisation request
    # =======================================================================

    async def next_reference() -> str:
        year = now_dt().year
        doc = await db.counters.find_one_and_update(
            {"_id": f"customization_{year}"}, {"$inc": {"seq": 1}},
            upsert=True, return_document=ReturnDocument.AFTER)
        return f"AG-{year}-{doc['seq']:04d}"

    @api_router.post("/customization/submit")
    async def submit_customization(payload: CustomizationIn, request: Request):
        if payload.website:
            raise HTTPException(status_code=400, detail="Submission rejected.")
        existing = await db.customer_customization_requests.find_one({"client_token": payload.client_token},
                                                                    {"_id": 0, "reference_id": 1, "id": 1})
        if existing:  # retry of a request that already saved - no duplicate
            return {"ok": True, "reference_id": existing["reference_id"], "id": existing["id"], "duplicate": True}
        rate_limit(request, "cust_submit", 8, 3600)

        # Resolve products from the real catalogue - never trust names/prices from the browser.
        box_ids = [i.product_id for i in payload.gift_box_items]
        all_ids = list(dict.fromkeys(payload.product_ids + box_ids))[:40]
        prods = await db.products.find({"id": {"$in": all_ids}}, {"_id": 0}).to_list(50) if all_ids else []
        by_id = {p["id"]: p for p in prods}
        products = [{
            "id": p["id"], "name": p.get("name", ""), "image_url": p.get("image_url", ""),
            "moq": p.get("moq") or 1, "price": p.get("price") or "",
        } for pid in all_ids if (p := by_id.get(pid))]

        qty = payload.quantity or payload.recipients
        moq_warnings = [f'{p["name"]}: MOQ {p["moq"]}' for p in products if qty and p["moq"] > qty]

        # Server-side estimate - only when every product has a real price.
        estimate = None
        lines = []
        if payload.gift_box_items:
            for it in payload.gift_box_items:
                p = by_id.get(it.product_id)
                if p:
                    lines.append((p, it.qty))
        else:
            lines = [(by_id[p["id"]], 1) for p in products]
        prices = [(parse_price(p.get("price")), n) for p, n in lines]
        if lines and all(pr for pr, _ in prices):
            unit = round(sum(pr * n for pr, n in prices), 2)
            estimate = {"per_unit": unit, "units": qty or 1, "total": round(unit * (qty or 1), 2),
                        "note": "Indicative only, from listed prices; final quotation may differ."}

        # Attach uploads (must exist, be unattached and recent)
        files = {}
        for field, kind in (("logo_upload_id", "logo"), ("reference_upload_id", "reference"), ("mockup_upload_id", "mockup")):
            uid = getattr(payload, field)
            if not uid:
                continue
            up = await db.customer_uploads.find_one({"id": uid, "attached_to": None}, {"_id": 0})
            if up:
                files[kind] = uid

        for uid in payload.mockup_upload_ids[:6]:
            if uid and await db.customer_uploads.find_one({"id": uid, "attached_to": None, "kind": "mockup"}, {"_id": 1}):
                files.setdefault("mockups", []).append(uid)
        if payload.artwork_upload_id and await db.customer_uploads.find_one(
                {"id": payload.artwork_upload_id, "attached_to": None}, {"_id": 1}):
            files["artwork"] = payload.artwork_upload_id
        if payload.request_type == "personalisation" and not payload.design_approved:
            raise HTTPException(status_code=400, detail="Please review and approve your design preview before submitting.")

        rid = str(uuid.uuid4())
        ref = await next_reference()
        t = now_iso()
        doc = {
            "id": rid,
            "reference_id": ref,
            "request_type": payload.request_type,
            "source": payload.source,
            "customer_name": payload.customer_name.strip(),
            "company": payload.company.strip(),
            "phone": payload.phone,
            "email": payload.email,
            "products": products,
            "product_ids": [p["id"] for p in products],
            "quantity": payload.quantity,
            "recipients": payload.recipients,
            "moq_warnings": moq_warnings,
            "budget_per_person": payload.budget_per_person,
            "total_budget": payload.total_budget,
            "occasion": payload.occasion,
            "event_date": payload.event_date,
            "delivery_city": payload.delivery_city,
            "delivery_requirements": payload.delivery_requirements,
            "colours": payload.colours,
            "variations": payload.variations,
            "branding_instructions": payload.branding_instructions,
            "branding": {k: clean_str(v, 60) for k, v in list(payload.branding.items())[:10]},
            "packaging": payload.packaging,
            "gift_message": payload.gift_message,
            "gift_box_items": [{"product_id": i.product_id, "qty": i.qty,
                                "name": by_id.get(i.product_id, {}).get("name", "")} for i in payload.gift_box_items],
            "files": files,
            "design": clean_design(payload.design),
            "design_approved": payload.design_approved,
            "notes": payload.notes,
            "ai_summary": payload.ai_summary if payload.ai_summary_consent else "",
            "language": payload.language,
            "estimate": estimate,
            "status": "NEW",
            "is_read": False,
            "archived": False,
            "admin_notes": [],
            "quotation": None,
            "history": [{"at": t, "action": "submitted", "status": "NEW", "by": "customer"}],
            "client_token": payload.client_token,
            "created_at": t,
            "updated_at": t,
        }
        try:
            await db.customer_customization_requests.insert_one(doc)
        except DuplicateKeyError:
            existing = await db.customer_customization_requests.find_one({"client_token": payload.client_token},
                                                                        {"_id": 0, "reference_id": 1, "id": 1})
            if existing:
                return {"ok": True, "reference_id": existing["reference_id"], "id": existing["id"], "duplicate": True}
            raise HTTPException(status_code=500, detail="Could not save your request. Please try again.")
        if files:
            ids = [u for v in files.values() for u in (v if isinstance(v, list) else [v])]
            await db.customer_uploads.update_many({"id": {"$in": ids}}, {"$set": {"attached_to": rid}})
        return {"ok": True, "reference_id": ref, "id": rid}

    # =======================================================================
    # ADMIN: customisation requests
    # =======================================================================

    def request_filter(view: str, rtype: str, status: str, q: str) -> Dict[str, Any]:
        f: Dict[str, Any] = {}
        if view == "archived":
            f["archived"] = True
        else:
            f["archived"] = {"$ne": True}
        if view == "new":
            f["status"] = "NEW"
        elif view == "completed":
            f["status"] = "COMPLETED"
        elif view in REQUEST_TYPES:
            f["request_type"] = view
        if rtype and rtype in REQUEST_TYPES:
            f["request_type"] = rtype
        if status and status in STATUSES:
            f["status"] = status
        if q:
            rx = {"$regex": re.escape(q.strip()[:80]), "$options": "i"}
            f["$or"] = [{"reference_id": rx}, {"customer_name": rx}, {"company": rx}, {"phone": rx},
                        {"email": rx}, {"products.name": rx}, {"occasion": rx}]
        return f

    LIST_FIELDS = {"_id": 0, "id": 1, "reference_id": 1, "request_type": 1, "customer_name": 1, "company": 1,
                   "products": 1, "quantity": 1, "recipients": 1, "budget_per_person": 1, "total_budget": 1,
                   "status": 1, "is_read": 1, "created_at": 1, "updated_at": 1, "source": 1, "occasion": 1}

    @api_router.get("/admin/customization/requests")
    async def list_requests(view: str = "all", type: str = "", status: str = "", q: str = "",
                            sort: str = "newest", skip: int = 0, limit: int = 20,
                            admin=Depends(get_current_admin)):
        f = request_filter(view, type, status, q)
        order = {"newest": [("created_at", -1)], "oldest": [("created_at", 1)],
                 "updated": [("updated_at", -1)], "name": [("customer_name", 1)]}.get(sort, [("created_at", -1)])
        limit = max(1, min(limit, 100))
        total = await db.customer_customization_requests.count_documents(f)
        items = await db.customer_customization_requests.find(f, LIST_FIELDS).sort(order).skip(max(skip, 0)).to_list(limit)
        for it in items:
            it["product_names"] = ", ".join(p.get("name", "") for p in (it.pop("products", None) or []))[:200]
        return {"items": items, "total": total}

    @api_router.get("/admin/customization/summary")
    async def requests_summary(admin=Depends(get_current_admin)):
        coll = db.customer_customization_requests
        base = {"archived": {"$ne": True}}
        by_type = {r["_id"]: r["n"] async for r in coll.aggregate([{"$match": base}, {"$group": {"_id": "$request_type", "n": {"$sum": 1}}}])}
        by_status = {r["_id"]: r["n"] async for r in coll.aggregate([{"$match": base}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}])}
        latest = await coll.find(base, {"_id": 0, "id": 1, "reference_id": 1, "customer_name": 1, "request_type": 1,
                                        "status": 1, "created_at": 1, "is_read": 1}).sort("created_at", -1).to_list(5)
        return {
            "total": sum(by_type.values()),
            "unread": await coll.count_documents({**base, "is_read": False}),
            "new": by_status.get("NEW", 0),
            "archived": await coll.count_documents({"archived": True}),
            "by_type": by_type,
            "by_status": by_status,
            "latest": latest,
            "types": REQUEST_TYPES,
            "statuses": STATUSES,
        }

    @api_router.get("/admin/customization/requests/{req_id}")
    async def get_request(req_id: str, admin=Depends(get_current_admin)):
        doc = await db.customer_customization_requests.find_one({"id": req_id}, {"_id": 0, "client_token": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Request not found")
        if not doc.get("is_read"):
            await db.customer_customization_requests.update_one({"id": req_id}, {"$set": {"is_read": True}})
            doc["is_read"] = True
        return doc

    @api_router.patch("/admin/customization/requests/{req_id}")
    async def patch_request(req_id: str, payload: StatusPatch, admin=Depends(get_current_admin)):
        doc = await db.customer_customization_requests.find_one({"id": req_id}, {"_id": 0, "status": 1})
        if not doc:
            raise HTTPException(status_code=404, detail="Request not found")
        t = now_iso()
        sets: Dict[str, Any] = {"updated_at": t}
        events = []
        if payload.status is not None:
            if payload.status not in STATUSES:
                raise HTTPException(status_code=400, detail="Invalid status")
            if payload.status != doc.get("status"):
                sets["status"] = payload.status
                events.append({"at": t, "action": "status_changed", "from": doc.get("status"),
                               "status": payload.status, "by": admin["username"], "note": payload.note})
        if payload.archived is not None:
            sets["archived"] = payload.archived
            events.append({"at": t, "action": "archived" if payload.archived else "unarchived", "by": admin["username"]})
        if payload.quotation is not None:
            q = payload.quotation
            items = []
            for it in (q.get("items") or [])[:40]:
                try:
                    qty = max(0, int(float(it.get("qty") or 0)))
                    unit = max(0.0, float(it.get("unit_price") or 0))
                except (TypeError, ValueError):
                    raise HTTPException(status_code=400, detail="Quotation quantities and prices must be numbers")
                items.append({"name": clean_str(it.get("name"), 200), "qty": qty, "unit_price": unit,
                              "amount": round(qty * unit, 2)})
            subtotal = round(sum(i["amount"] for i in items), 2)
            try:
                gst = max(0.0, min(float(q.get("gst_percent") or 0), 28.0))
            except (TypeError, ValueError):
                gst = 0.0
            sets["quotation"] = {
                "items": items, "subtotal": subtotal, "gst_percent": gst,
                "gst_amount": round(subtotal * gst / 100, 2),
                "total": round(subtotal * (1 + gst / 100), 2),
                "terms": clean_str(q.get("terms"), 2000), "valid_days": int(q.get("valid_days") or 15),
                "updated_at": t, "by": admin["username"],
            }
            events.append({"at": t, "action": "quotation_saved", "by": admin["username"]})
        update: Dict[str, Any] = {"$set": sets}
        if events:
            update["$push"] = {"history": {"$each": events}}
        await db.customer_customization_requests.update_one({"id": req_id}, update)
        return await db.customer_customization_requests.find_one({"id": req_id}, {"_id": 0, "client_token": 0})

    @api_router.post("/admin/customization/requests/{req_id}/notes")
    async def add_note(req_id: str, payload: NoteIn, admin=Depends(get_current_admin)):
        t = now_iso()
        note = {"id": str(uuid.uuid4()), "text": payload.text.strip(), "by": admin["username"], "at": t}
        res = await db.customer_customization_requests.update_one(
            {"id": req_id},
            {"$push": {"admin_notes": note, "history": {"at": t, "action": "note_added", "by": admin["username"]}},
             "$set": {"updated_at": t}})
        if res.matched_count == 0:
            raise HTTPException(status_code=404, detail="Request not found")
        return note

    @api_router.post("/admin/customization/requests/{req_id}/contact-log")
    async def log_contact(req_id: str, payload: NoteIn, admin=Depends(get_current_admin)):
        """Records that an admin OPENED WhatsApp / phone / email for this request.
        It does not (and cannot) confirm the message was actually sent."""
        t = now_iso()
        await db.customer_customization_requests.update_one(
            {"id": req_id},
            {"$push": {"history": {"at": t, "action": "contact_opened", "channel": clean_str(payload.text, 30),
                                   "by": admin["username"]}}, "$set": {"updated_at": t}})
        return {"ok": True}

    @api_router.get("/admin/customization/files/{upload_id}")
    async def get_customer_file(upload_id: str, admin=Depends(get_current_admin)):
        up = await db.customer_uploads.find_one({"id": upload_id}, {"_id": 0})
        if not up:
            raise HTTPException(status_code=404, detail="File not found")
        if not cloudinary_enabled:
            raise HTTPException(status_code=503, detail="File storage is not configured on this server.")
        import cloudinary.utils
        signed, _ = cloudinary.utils.cloudinary_url(up["public_id"], type="authenticated", sign_url=True,
                                                    resource_type="image", secure=True, format=up.get("ext"))

        def _fetch():
            return requests.get(signed, timeout=20)

        r = await asyncio.to_thread(_fetch)
        if r.status_code != 200:
            raise HTTPException(status_code=502, detail="Could not fetch the file from storage.")
        return Response(content=r.content, media_type=up.get("content_type", "application/octet-stream"),
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                                 "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"})

    @api_router.get("/admin/customization/export")
    async def export_requests(view: str = "all", type: str = "", status: str = "", q: str = "",
                              admin=Depends(get_current_admin)):
        f = request_filter(view, type, status, q)
        rows = await db.customer_customization_requests.find(f, {"_id": 0}).sort("created_at", -1).to_list(5000)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Reference", "Submitted", "Type", "Status", "Customer", "Company", "Phone", "Email",
                    "Products", "Quantity", "Recipients", "Budget/Person", "Total Budget", "Occasion",
                    "Event Date", "Delivery City", "Delivery Requirements", "Colours", "Branding", "Packaging",
                    "Notes", "Admin Notes"])

        def safe(v):  # avoid spreadsheet formula injection
            s = "" if v is None else str(v)
            return "'" + s if s[:1] in ("=", "+", "-", "@") else s

        for r in rows:
            w.writerow([safe(x) for x in [
                r.get("reference_id"), r.get("created_at"), REQUEST_TYPES.get(r.get("request_type"), r.get("request_type")),
                r.get("status"), r.get("customer_name"), r.get("company"), r.get("phone"), r.get("email"),
                "; ".join(p.get("name", "") for p in r.get("products") or []), r.get("quantity"), r.get("recipients"),
                r.get("budget_per_person"), r.get("total_budget"), r.get("occasion"), r.get("event_date"),
                r.get("delivery_city"), r.get("delivery_requirements"), r.get("colours"),
                r.get("branding_instructions"), r.get("packaging"), r.get("notes"),
                " | ".join(n.get("text", "") for n in r.get("admin_notes") or []),
            ]])
        return Response(content=buf.getvalue().encode("utf-8-sig"), media_type="text/csv",
                        headers={"Content-Disposition": 'attachment; filename="customization-requests.csv"'})

    # ---------------- Enquiry assistant ----------------
    @api_router.post("/admin/customization/requests/{req_id}/assist")
    async def enquiry_assist(req_id: str, admin=Depends(get_current_admin)):
        doc = await db.customer_customization_requests.find_one({"id": req_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Request not found")
        text = " ".join(str(doc.get(k) or "") for k in ("notes", "branding_instructions", "delivery_requirements",
                                                       "occasion", "ai_summary", "gift_message"))
        extracted = parse_requirements(text)
        qty = doc.get("quantity") or doc.get("recipients") or extracted.get("quantity")
        budget = doc.get("budget_per_person") or extracted.get("budget_per_person")
        missing = []
        if not doc.get("products"):
            missing.append("Which products they want")
        if not qty:
            missing.append("Quantity")
        if not budget and not doc.get("total_budget"):
            missing.append("Budget")
        if not (doc.get("delivery_city") or extracted.get("delivery_city")):
            missing.append("Delivery city")
        if not (doc.get("event_date") or extracted.get("delivery_days")):
            missing.append("Required delivery date")
        if doc.get("request_type") in ("branding", "product_customization") and not doc.get("files", {}).get("logo"):
            missing.append("Logo file (vector/high-resolution)")

        prods = ", ".join(p["name"] for p in doc.get("products") or []) or "products to be confirmed"
        summary = (f'{doc.get("customer_name")}{" from " + doc["company"] if doc.get("company") else ""} requested '
                   f'{REQUEST_TYPES.get(doc.get("request_type"), "a request")}: {prods}.'
                   f'{" Quantity " + str(qty) + "." if qty else ""}'
                   f'{" Budget ₹" + str(int(budget)) + " per person." if budget else ""}'
                   f'{" Occasion: " + doc["occasion"] + "." if doc.get("occasion") else ""}'
                   f'{" MOQ issues: " + "; ".join(doc["moq_warnings"]) + "." if doc.get("moq_warnings") else ""}')
        ask = ("\n\nTo prepare an accurate quotation, could you please confirm: " + ", ".join(missing).lower() + "?") if missing else ""
        reply = (f'Hi {doc.get("customer_name", "").split(" ")[0]},\n\nThank you for your enquiry '
                 f'({doc.get("reference_id")}) with Amazing Groups. We have noted your requirement for {prods}'
                 f'{" (" + str(qty) + " units)" if qty else ""}.{ask}\n\n'
                 f'Our team will share the quotation and customisation options shortly.\n\nRegards,\nAmazing Groups')
        method = "rule-based"
        s = await get_ai_settings()
        if s["features"].get("analytics") and gemini_block_reason(s) is None:
            prompt = ("Rewrite this customer reply for a corporate gifting company so it is warm and professional. "
                      "Keep every fact, do not add prices or promises. Return only the reply text.\n\n" + anonymise(reply))
            better = await gemini_generate("enquiry_assistant", prompt)
            if better and len(better) > 40:
                reply, method = better.strip()[:3000], "gemini"
        await log_usage("enquiry_assistant", "gemini" if method == "gemini" else "local", True)
        suggested = []
        if doc.get("occasion") or text.strip():
            prods_all, _ = await catalogue()
            catalogue_sync["products"] = prods_all
            picks, _, _ = recommend(parse_requirements(text + " " + (doc.get("occasion") or "")), text, limit=4)
            suggested = [{"id": p["id"], "name": p["name"]} for p, _ in picks]
        return {"summary": summary, "extracted": {**extracted, "quantity": qty, "budget_per_person": budget},
                "missing": missing, "draft_reply": reply, "suggested_products": suggested, "method": method,
                "warning": "Draft only - review before sending. Nothing has been sent."}

    # =======================================================================
    # Popular Corporate Products
    # =======================================================================

    async def popular_config() -> Dict[str, Any]:
        doc = await db.settings.find_one({"key": "popular_corporate"}, {"_id": 0}) or {}
        return {**POPULAR_DEFAULTS, **doc}

    @api_router.get("/popular-corporate")
    async def popular_public():
        cfg = await popular_config()
        if not cfg.get("enabled") or not cfg.get("product_ids"):
            return {"enabled": False, "heading": cfg["heading"], "subtitle": cfg["subtitle"], "products": []}
        q = await public_product_filter()
        ids = cfg["product_ids"]
        found = await db.products.find({"$and": [q, {"id": {"$in": ids}}]}, {"_id": 0}).to_list(len(ids))
        by_id = {p["id"]: p for p in found}
        products = [by_id[i] for i in ids if i in by_id and by_id[i].get("image_url")][: cfg["max_items"]]
        return {"enabled": bool(products), "heading": cfg["heading"], "subtitle": cfg["subtitle"], "products": products}

    @api_router.get("/admin/popular-corporate")
    async def popular_admin_get(admin=Depends(get_current_admin)):
        cfg = await popular_config()
        ids = cfg.get("product_ids") or []
        found = await db.products.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1, "image_url": 1,
                                                             "status": 1, "moq": 1, "price": 1}).to_list(len(ids) or 1)
        by_id = {p["id"]: p for p in found}
        cfg["products"] = [by_id[i] for i in ids if i in by_id]
        cfg["missing_ids"] = [i for i in ids if i not in by_id]
        return cfg

    @api_router.put("/admin/popular-corporate")
    async def popular_admin_put(payload: PopularIn, admin=Depends(get_current_admin)):
        ids = list(dict.fromkeys(i for i in payload.product_ids if i))  # de-duplicate, keep order
        if ids:
            q = await public_product_filter()
            valid = {p["id"] for p in await db.products.find({"$and": [q, {"id": {"$in": ids}}]},
                                                              {"_id": 0, "id": 1}).to_list(len(ids))}
            rejected = [i for i in ids if i not in valid]
            ids = [i for i in ids if i in valid]
        else:
            rejected = []
        doc = {"key": "popular_corporate", "enabled": payload.enabled,
               "heading": payload.heading.strip() or POPULAR_DEFAULTS["heading"],
               "subtitle": payload.subtitle.strip(), "product_ids": ids, "max_items": payload.max_items,
               "updated_at": now_iso()}
        await db.settings.update_one({"key": "popular_corporate"}, {"$set": doc}, upsert=True)
        return {"ok": True, "saved_ids": ids, "rejected_ids": rejected}

    # =======================================================================
    # ADMIN: AI settings + usage (AI Control Centre)
    # =======================================================================

    @api_router.get("/admin/ai/settings")
    async def ai_settings_get(admin=Depends(get_current_admin)):
        s = await get_ai_settings()
        state = await db.settings.find_one({"key": "ai_provider_state"}, {"_id": 0}) or {}
        return {**s, "feature_labels": AI_FEATURES, "gemini_key_present": bool(GEMINI_KEY),
                "gemini_block_reason": gemini_block_reason(s), "provider_state": state,
                "blocked_model_words": BLOCKED_MODEL_WORDS}

    @api_router.patch("/admin/ai/settings")
    async def ai_settings_patch(payload: AISettingsIn, admin=Depends(get_current_admin)):
        model = payload.gemini.model.strip().lower()
        if model and not MODEL_NAME_RE.match(model):
            raise HTTPException(status_code=400, detail="Invalid model name")
        if model and any(w in model for w in BLOCKED_MODEL_WORDS):
            raise HTTPException(status_code=400, detail="That model family has no free tier and is blocked by the ₹0 policy.")
        if payload.gemini.enabled and not payload.gemini.free_tier_confirmed:
            raise HTTPException(status_code=400, detail="Confirm the key's project has no billing before enabling Gemini.")
        doc = {
            "key": "ai_settings",
            "global_enabled": payload.global_enabled,
            "features": {k: bool(payload.features.get(k, True)) for k in AI_FEATURES},
            "gemini": {"enabled": payload.gemini.enabled, "model": model, "daily_cap": payload.gemini.daily_cap,
                       "free_tier_confirmed": payload.gemini.free_tier_confirmed},
            "updated_at": now_iso(), "updated_by": admin["username"],
        }
        await db.settings.update_one({"key": "ai_settings"}, {"$set": doc}, upsert=True)
        # Saving settings clears any provider cooldown so a fixed key/model can be retried once.
        await db.settings.update_one({"key": "ai_provider_state"}, {"$unset": {"gemini_blocked_until": ""}})
        return await ai_settings_get(admin)

    @api_router.post("/admin/ai/test-gemini")
    async def ai_test_gemini(admin=Depends(get_current_admin)):
        """One tiny request to check the key + model. Counts toward the daily cap like any call."""
        s = await get_ai_settings()
        model = (s["gemini"].get("model") or "").lower()
        if not GEMINI_KEY:
            return {"ok": False, "message": "GEMINI_API_KEY is not set on the server (Render → Environment)."}
        if not MODEL_NAME_RE.match(model):
            return {"ok": False, "message": "Enter a model name first (copy it exactly from AI Studio), then Save."}
        if any(w in model for w in BLOCKED_MODEL_WORDS):
            return {"ok": False, "message": "That model family has no free tier and is blocked by the ₹0 policy."}
        if not s["gemini"].get("free_tier_confirmed"):
            return {"ok": False, "message": "Tick the no-billing confirmation first."}
        out = await gemini_generate("connection_test", 'Reply with the JSON {"ok": true} only.', json_mode=True, force=True)
        if out:
            return {"ok": True, "message": f"Connected to {s['gemini']['model']}. Gemini is working."
                    + ("" if s["gemini"].get("enabled") else " Tick 'Use Gemini' and save to turn it on for customers.")}
        state = await db.settings.find_one({"key": "ai_provider_state"}, {"_id": 0}) or {}
        last = await db.ai_usage_logs.find_one({"provider": "gemini"}, {"_id": 0, "error_type": 1}, sort=[("created_at", -1)])
        err = (last or {}).get("error_type") or state.get("gemini_last_error") or "unknown_error"
        hints = {
            "auth_or_billing_error": "Google rejected the key. Check GEMINI_API_KEY on Render is the full key and the Generative Language API is enabled.",
            "model_not_found": "That model name doesn't exist for your key. Copy an exact model name from AI Studio.",
            "rate_limit": "Free-tier rate limit hit. Wait a minute and try again.",
            "quota_exhausted": "Today's free quota for this model is used up. Try a different free model or wait until tomorrow.",
            "daily_cap_reached": "Your daily cap in this page is reached. Raise it or wait until tomorrow.",
            "network_error": "The server couldn't reach Google. Try again shortly.",
        }
        return {"ok": False, "message": hints.get(err, f"Gemini returned an error ({err})."), "error": err}

    @api_router.get("/admin/ai/usage")
    async def ai_usage(admin=Depends(get_current_admin)):
        coll = db.ai_usage_logs
        total = await coll.count_documents({})
        ok = await coll.count_documents({"ok": True})
        by_feature = [{"feature": r["_id"], "total": r["n"], "ok": r["ok"]} async for r in coll.aggregate([
            {"$group": {"_id": "$feature", "n": {"$sum": 1}, "ok": {"$sum": {"$cond": ["$ok", 1, 0]}}}},
            {"$sort": {"n": -1}}])]
        by_provider = {r["_id"]: r["n"] async for r in coll.aggregate([{"$group": {"_id": "$provider", "n": {"$sum": 1}}}])}
        errors = {r["_id"]: r["n"] async for r in coll.aggregate([
            {"$match": {"ok": False}}, {"$group": {"_id": "$error_type", "n": {"$sum": 1}}}])}
        days = [{"day": r["_id"], "n": r["n"]} async for r in coll.aggregate([
            {"$group": {"_id": "$day", "n": {"$sum": 1}}}, {"$sort": {"_id": -1}}, {"$limit": 14}])]
        last_ok = await coll.find_one({"ok": True}, {"_id": 0, "created_at_dt": 0}, sort=[("created_at", -1)])
        last_fail = await coll.find_one({"ok": False}, {"_id": 0, "created_at_dt": 0}, sort=[("created_at", -1)])
        recent = await coll.find({}, {"_id": 0, "created_at_dt": 0}).sort("created_at", -1).to_list(25)
        today = now_dt().strftime("%Y-%m-%d")
        gemini_today = await coll.count_documents({"provider": "gemini", "day": today})
        return {
            "total": total, "successful": ok, "failed": total - ok,
            "rate_limit_errors": errors.get("rate_limit", 0),
            "quota_errors": errors.get("quota_exhausted", 0) + errors.get("daily_cap_reached", 0),
            "errors": errors, "by_feature": by_feature, "by_provider": by_provider, "by_day": days,
            "last_success": last_ok, "last_failure": last_fail, "recent": recent,
            "gemini_requests_today": gemini_today,
            "estimated_additional_spend_inr": 0,
            "spend_note": "Only free-tier Gemini (no-billing project) or local processing is ever used, so additional AI spend is ₹0.",
            "retention_days": 90,
        }

    # =======================================================================
    # ADMIN: marketing generator
    # =======================================================================

    CHANNEL_TEMPLATES = {
        "instagram": "✨ {name} — {hook}\n\n{benefit}\n\n✅ Custom logo branding\n✅ Bulk orders{moq_line}\n✅ Pan-India delivery\n\n📩 DM us or WhatsApp for a quote!\n\n#CorporateGifting #AmazingGroups #CustomGifts{occ_tag} #BulkGifting #Mumbai",
        "facebook": "{hook} 🎁\n\nOur {name} is a favourite with businesses for {occ_phrase}. {benefit}\n\nAdd your company logo, order in bulk{moq_line_plain}, and we deliver across India.\n\nMessage us today for pricing.",
        "whatsapp": "Hi! 👋 Planning {occ_phrase}?\n\n*{name}* — {benefit_short}\n• Custom logo branding\n• Bulk pricing{moq_line_plain}\n• Pan-India delivery\n\nReply to this message for a quick quote. – Amazing Groups",
        "email": "Subject: {name} for {occ_phrase_cap}\n\nDear [Name],\n\n{hook}. Our {name} is a practical, premium gift that carries your brand every day. {benefit}\n\n• Custom logo printing / engraving\n• Bulk orders{moq_line_plain}\n• Pan-India delivery\n\nReply to this email or call us to receive a quotation.\n\nWarm regards,\nAmazing Groups",
        "seo_title": "{name} | Custom Branded Corporate Gift – Amazing Groups",
        "meta_description": "Order {name_l} with your company logo. Bulk corporate gifting{moq_line_plain}, premium quality and pan-India delivery from Amazing Groups, Mumbai.",
        "product_description": "{name} — {benefit} Ideal for {occ_phrase}, it can be customised with your company logo and ordered in bulk{moq_line_plain}. Amazing Groups delivers across India.",
        "highlights": "• Premium-quality {name_l}\n• Custom logo branding available\n• Ideal for {occ_phrase}\n• Bulk orders{moq_line_plain}\n• Pan-India delivery",
        "festival_campaign": "🎉 {occ_cap} Corporate Gifting is open!\n\nMake this {occ} memorable for your team and clients with {name_l} — branded with your logo.\n\n🗓 Book early: production slots fill fast before {occ}.\n📦 Bulk orders{moq_line_plain}\n🚚 Pan-India delivery\n\nWhatsApp us for the {occ} catalogue and pricing.",
    }

    @api_router.post("/admin/ai/marketing")
    async def marketing_generate(payload: MarketingIn, admin=Depends(get_current_admin)):
        await require_feature("marketing")
        p = None
        if payload.product_id:
            p = await db.products.find_one({"id": payload.product_id}, {"_id": 0})
        name = (p or {}).get("name") or "our corporate gift range"
        desc = re.sub(r"\s+", " ", (p or {}).get("description") or "").strip()
        first = re.split(r"(?<=[.!?])\s", desc)[0] if desc else "Premium quality, made to carry your brand."
        moq = (p or {}).get("moq") or 0
        occ = payload.occasion.strip() or ""
        values = {
            "name": name, "name_l": name.lower(), "hook": f"Make every {occ} gift count" if occ else "Gifts that carry your brand",
            "benefit": first[:220], "benefit_short": first[:120],
            "moq_line": f" (MOQ {moq})" if moq > 1 else "", "moq_line_plain": f" from {moq} pieces" if moq > 1 else "",
            "occ": occ or "the season", "occ_cap": (occ or "Festive").title(),
            "occ_phrase": f"{occ} gifting" if occ else "employee and client gifting",
            "occ_phrase_cap": f"{occ} Gifting".title() if occ else "Corporate Gifting",
            "occ_tag": " #" + re.sub(r"\W", "", occ.title()) + "Gifts" if occ else "",
        }
        tpl = CHANNEL_TEMPLATES.get(payload.channel, CHANNEL_TEMPLATES["instagram"])
        text = tpl.format(**values)
        method = "template"
        if payload.use_ai:
            s = await get_ai_settings()
            if gemini_block_reason(s) is None:
                lang = {"en": "English", "hi": "Hindi", "mr": "Marathi"}.get(payload.language, "English")
                prompt = (f"Write {payload.channel.replace('_', ' ')} copy for Amazing Groups (corporate gift supplier, Mumbai). "
                          f"Product: {name}. Facts: {anonymise(desc)[:600]}. Occasion: {occ or 'general corporate gifting'}. "
                          f"Tone: {payload.tone}. Language: {lang}. Use only these facts; never invent prices, "
                          "discounts, delivery times or certifications. Return only the copy.")
                out = await gemini_generate("marketing", prompt)
                if out and len(out.strip()) > 20:
                    text, method = out.strip()[:4000], "gemini"
        await log_usage("marketing", "gemini" if method == "gemini" else "local", True)
        return {"content": text, "method": method,
                "note": "Generated with Gemini (free tier) - review before publishing." if method == "gemini"
                else "Template-based draft (no AI model used) - review and edit before publishing."}

    @api_router.post("/admin/ai/marketing/drafts")
    async def marketing_save(payload: MarketingDraftIn, admin=Depends(get_current_admin)):
        doc = {**payload.model_dump(), "id": str(uuid.uuid4()), "created_at": now_iso(), "by": admin["username"]}
        if doc["status"] not in ("draft", "approved"):
            doc["status"] = "draft"
        await db.ai_marketing_campaigns.insert_one(doc)
        doc.pop("_id", None)
        return doc

    @api_router.get("/admin/ai/marketing/drafts")
    async def marketing_list(admin=Depends(get_current_admin)):
        return await db.ai_marketing_campaigns.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)

    @api_router.patch("/admin/ai/marketing/drafts/{draft_id}")
    async def marketing_patch(draft_id: str, payload: MarketingDraftIn, admin=Depends(get_current_admin)):
        sets = {"content": payload.content, "title": payload.title,
                "status": payload.status if payload.status in ("draft", "approved") else "draft",
                "updated_at": now_iso()}
        if sets["status"] == "approved":
            sets["approved_by"] = admin["username"]
        res = await db.ai_marketing_campaigns.update_one({"id": draft_id}, {"$set": sets})
        if res.matched_count == 0:
            raise HTTPException(status_code=404, detail="Draft not found")
        return {"ok": True}

    @api_router.delete("/admin/ai/marketing/drafts/{draft_id}")
    async def marketing_delete(draft_id: str, admin=Depends(get_current_admin)):
        await db.ai_marketing_campaigns.delete_one({"id": draft_id})
        return {"ok": True}

    # =======================================================================
    # ADMIN: business insights (MongoDB aggregations, no LLM)
    # =======================================================================

    async def _names(ids):
        docs = await db.products.find({"id": {"$in": list(ids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(len(ids) or 1)
        return {d["id"]: d["name"] for d in docs}

    async def q_top_enquired():
        rows = [r async for r in db.customer_customization_requests.aggregate([
            {"$unwind": "$product_ids"}, {"$group": {"_id": "$product_ids", "n": {"$sum": 1}}},
            {"$sort": {"n": -1}}, {"$limit": 10}])]
        clicks = [r async for r in db.analytics.aggregate([
            {"$match": {"event_type": "whatsapp_click", "product_id": {"$ne": None}}},
            {"$group": {"_id": "$product_id", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}, {"$limit": 10}])]
        names = await _names({r["_id"] for r in rows + clicks})
        table = [{"Product": names.get(r["_id"], r["_id"]), "Customisation requests": r["n"]} for r in rows]
        table2 = [{"Product": names.get(r["_id"], r["_id"]), "WhatsApp clicks": r["n"]} for r in clicks]
        if not table and not table2:
            return "No product enquiries have been recorded yet.", []
        return "Products with the most enquiries (customisation requests, then WhatsApp clicks):", table + table2

    async def q_categories():
        cats = {c["id"]: c["name"] for c in await db.categories.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
        rows = [r async for r in db.products.aggregate([{"$group": {"_id": "$category_id", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}])]
        return "Product count by category:", [{"Category": cats.get(r["_id"], "(no category)"), "Products": r["n"]} for r in rows]

    async def q_this_month():
        start = now_dt().replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()
        req = await db.customer_customization_requests.count_documents({"created_at": {"$gte": start}})
        cb = await db.callback_requests.count_documents({"created_at": {"$gte": start}})
        wa = await db.analytics.count_documents({"event_type": "whatsapp_click", "created_at": {"$gte": start}})
        return (f"This month: {req} customisation requests, {cb} callback requests, {wa} WhatsApp clicks.",
                [{"Source": "Customisation requests", "Count": req}, {"Source": "Callback requests", "Count": cb},
                 {"Source": "WhatsApp clicks", "Count": wa}])

    async def q_customised():
        rows = [r async for r in db.customer_customization_requests.aggregate([
            {"$match": {"request_type": {"$in": ["branding", "product_customization", "gift_box"]}}},
            {"$unwind": "$product_ids"}, {"$group": {"_id": "$product_ids", "n": {"$sum": 1}}},
            {"$sort": {"n": -1}}, {"$limit": 10}])]
        names = await _names({r["_id"] for r in rows})
        if not rows:
            return "No branding / customisation requests have been submitted yet.", []
        return "Most frequently customised products:", [{"Product": names.get(r["_id"], r["_id"]), "Requests": r["n"]} for r in rows]

    async def q_pending():
        rows = await db.customer_customization_requests.find(
            {"status": {"$in": ["NEW", "UNDER_REVIEW"]}, "archived": {"$ne": True}},
            {"_id": 0, "reference_id": 1, "customer_name": 1, "status": 1, "created_at": 1}).sort("created_at", 1).to_list(50)
        cb = await db.callback_requests.count_documents({"status": "pending"})
        table = [{"Reference": r["reference_id"], "Customer": r["customer_name"], "Status": r["status"],
                  "Submitted": r["created_at"][:10]} for r in rows]
        return f"{len(rows)} customisation requests awaiting action and {cb} pending callback requests.", table

    async def q_corporate():
        rows = [r async for r in db.customer_customization_requests.aggregate([
            {"$match": {"request_type": {"$in": ["corporate_gifting", "concierge", "gift_box"]}}},
            {"$unwind": "$product_ids"}, {"$group": {"_id": "$product_ids", "n": {"$sum": 1}}},
            {"$sort": {"n": -1}}, {"$limit": 10}])]
        names = await _names({r["_id"] for r in rows})
        if not rows:
            return "No corporate gifting requests with products have been submitted yet.", []
        return "Products most requested for corporate gifting:", [{"Product": names.get(r["_id"], r["_id"]), "Requests": r["n"]} for r in rows]

    async def q_types():
        rows = [r async for r in db.customer_customization_requests.aggregate([
            {"$group": {"_id": "$request_type", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}])]
        return "Requests by type:", [{"Type": REQUEST_TYPES.get(r["_id"], r["_id"]), "Requests": r["n"]} for r in rows]

    async def q_views():
        rows = [r async for r in db.analytics.aggregate([
            {"$match": {"event_type": "product_view", "product_id": {"$ne": None}}},
            {"$group": {"_id": "$product_id", "name": {"$first": "$product_name"}, "n": {"$sum": 1}}},
            {"$sort": {"n": -1}}, {"$limit": 10}])]
        return "Most viewed products:", [{"Product": r.get("name") or r["_id"], "Views": r["n"]} for r in rows]

    async def q_catalogue_health():
        no_price = await db.products.count_documents({"$or": [{"price": ""}, {"price": None}, {"price": {"$exists": False}}]})
        no_tiers = await db.products.count_documents({"$or": [{"bulk_pricing": []}, {"bulk_pricing": {"$exists": False}}]})
        inactive = await db.products.count_documents({"status": "inactive"})
        total = await db.products.count_documents({})
        return (f"{total} products: {no_price} without a price, {no_tiers} without bulk-pricing tiers, {inactive} inactive.",
                [{"Check": "Products without price", "Count": no_price}, {"Check": "Without bulk pricing", "Count": no_tiers},
                 {"Check": "Inactive", "Count": inactive}, {"Check": "Total", "Count": total}])

    INSIGHTS = [
        ("Which products receive the most enquiries?", ("enquir", "most request", "popular product", "leads"), q_top_enquired),
        ("Which categories contain the most products?", ("categor",), q_categories),
        ("How many enquiries arrived this month?", ("this month", "month"), q_this_month),
        ("Which products are frequently customised?", ("customis", "customiz", "brand"), q_customised),
        ("Which requests are pending?", ("pending", "awaiting", "open request", "follow"), q_pending),
        ("Which products are most requested for corporate gifting?", ("corporate",), q_corporate),
        ("How many requests of each type?", ("type", "breakdown"), q_types),
        ("Which products are viewed the most?", ("view", "traffic", "visited"), q_views),
        ("How complete is the catalogue (prices, tiers)?", ("price", "catalogue", "catalog", "health", "missing"), q_catalogue_health),
    ]

    # More specific intents are checked before broad ones ("enquiries this month"
    # must not be answered by the generic "most enquiries" query).
    INSIGHT_PRIORITY = ["q_this_month", "q_pending", "q_customised", "q_corporate", "q_types", "q_views",
                        "q_catalogue_health", "q_categories", "q_top_enquired"]

    @api_router.get("/admin/ai/insights")
    async def insights_list(admin=Depends(get_current_admin)):
        return {"questions": [q for q, _, _ in INSIGHTS]}

    @api_router.post("/admin/ai/insights")
    async def insights_answer(payload: InsightIn, admin=Depends(get_current_admin)):
        await require_feature("analytics")
        ql = payload.question.lower()
        fn = next((f for q, _, f in INSIGHTS if ql.strip(" ?") == q.lower().strip(" ?")), None)
        if fn is None:
            for q, keys, f in sorted(INSIGHTS, key=lambda x: INSIGHT_PRIORITY.index(x[2].__name__)):
                if any(k in ql for k in keys):
                    fn = f
                    break
        await log_usage("analytics", "local", fn is not None, "" if fn else "no_matching_query")
        if not fn:
            return {"answer": "I can only answer questions that map to a real database query. Try one of the suggested questions.",
                    "table": [], "method": "database query", "matched": False}
        answer, table = await fn()
        return {"answer": answer, "table": table, "method": "database query", "matched": True}

    return ensure_indexes
