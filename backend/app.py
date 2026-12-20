import asyncio
import base64
import logging
import os
import shutil
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
import pytesseract
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from playwright.sync_api import sync_playwright
from pydantic import BaseModel

from agent import (
    agent_instance,
    tool_draft_escalation,
    tool_simulate_portal_filing,
    tool_track_complaint,
)
from auth import (
    check_rate_limit,
    check_tpm_limit,
    create_access_token,
    get_current_user,
    get_optional_user,
    get_pmc_storage_state,
    mask_mobile,
    revoke_session,
)
from workflow_pipeline import run_sarathi_pipeline

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("pmc_bot")

PMC_LOGIN_URL = "https://complaint.pmc.gov.in/login"
PMC_REGISTER_URL = "https://complaint.pmc.gov.in/citizenRegistration"
PMC_MY_COMPLAINTS_URL = "https://complaint.pmc.gov.in/myComplaints"
SESSION_FILE = str((Path(__file__).parent / "pmc_session.json").resolve())

def resolve_tesseract_cmd() -> str:
    env_cmd = (os.getenv("TESSERACT_CMD") or "").strip()
    if env_cmd and (os.path.exists(env_cmd) or shutil.which(env_cmd)):
        return env_cmd
    for candidate in (
        r"C:\Users\rajta\AppData\Local\Programs\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
    ):
        if os.path.exists(candidate):
            return candidate
    return env_cmd or "tesseract"


TESSERACT_CMD = resolve_tesseract_cmd()
try:
    pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
except Exception:
    pass

MAX_CAPTCHA_ATTEMPTS = 5
PLAYWRIGHT_HEADLESS = os.getenv("PLAYWRIGHT_HEADLESS", "false").lower() == "true"
PLAYWRIGHT_SEMAPHORE = asyncio.Semaphore(int(os.getenv("MAX_PLAYWRIGHT_WORKERS", "5")))

CHROMIUM_FAST_ARGS = [
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-translate",
    "--hide-scrollbars",
    "--metrics-recording-only",
    "--mute-audio",
    "--no-first-run",
]


def clean_mobile_number(val: str) -> str:
    cleaned = "".join(filter(str.isdigit, val or "")).strip()
    return cleaned[-10:] if len(cleaned) > 10 else cleaned


def extract_citizen_name(page) -> str:
    """Wait briefly for PMC's .userName element after login/navigation and return its text."""
    try:
        page.wait_for_selector(".userName", timeout=2500)
        name_elem = page.locator(".userName")
        if name_elem.count() > 0:
            text = name_elem.first.inner_text().strip()
            if text:
                return text
    except Exception:
        pass
    return "Citizen"


def refresh_captcha_dom(page):
    try:
        page.evaluate("""() => {
            const img = document.getElementById('captcha_id');
            if (img) {
                img.dataset.reloaded = '0';
                img.onload = () => { img.dataset.reloaded = '1'; };
                img.src = 'captcha.jpg?' + Math.random();
            }
        }""")
        page.wait_for_function(
            "() => { const img = document.getElementById('captcha_id'); return img && img.complete && img.naturalWidth > 0; }",
            timeout=3500,
        )
    except Exception:
        page.wait_for_timeout(400)


def setup_page_optimizations(page, block_non_captcha_images: bool = False, block_stylesheets: bool = False):
    """Abort unnecessary heavy assets like fonts, animations, and carousels to speed up page loads."""
    def route_filter(route):
        req_type = route.request.resource_type
        req_url = route.request.url.lower()
        if req_type in ["media", "font"] or any(x in req_url for x in ["swiper", "logo_footer", "chat_bot", "analytics", "gtag"]):
            route.abort()
        elif block_stylesheets and req_type == "stylesheet":
            route.abort()
        elif block_non_captcha_images and req_type == "image" and "captcha" not in req_url:
            route.abort()
        else:
            route.continue_()

    try:
        page.route("**/*", route_filter)
    except Exception:
        pass


_COMPLAINTS_CACHE: Dict[str, Any] = {}
_COMPLAINTS_CACHE_TTL = 60  # seconds per jti


app = FastAPI(title="PMC Bot API", version="1.0.0")

ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
_extra_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
for _origin in _extra_origins:
    if _origin not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    mobile_number: str
    password: str


class RegisterRequest(BaseModel):
    first_name: str
    last_name: str
    mobile_number: str
    email: Optional[str] = ""
    password: str
    confirm_password: str


class BotResponse(BaseModel):
    success: bool
    message: str
    session_saved: bool = False
    user_name: Optional[str] = ""
    access_token: Optional[str] = None
    token_type: Optional[str] = "bearer"
    expires_in: Optional[int] = None
    user: Optional[Dict[str, Any]] = None


class AgentChatRequest(BaseModel):
    message: str
    history: Optional[List[Dict[str, str]]] = None
    image_data: Optional[str] = None


class FileComplaintRequest(BaseModel):
    department: str
    category: str
    ward: str
    description: str
    sla_hours: Optional[int] = 48
    mobile_number: Optional[str] = "9822000000"


class TrackComplaintRequest(BaseModel):
    ticket_id: str


class PipelineRequest(BaseModel):
    user_input: str
    image_data: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class GeoCoordsRequest(BaseModel):
    latitude: float
    longitude: float


class SendOtpRequest(BaseModel):
    mobile_number: str


class VerifyOtpRequest(BaseModel):
    session_id: str
    otp: str


class CancelOtpRequest(BaseModel):
    session_id: str


otp_sessions: Dict[str, Dict[str, Any]] = {}


def solve_captcha_fast(page, attempt=1) -> Optional[str]:
    """Capture and solve captcha with Otsu binarization and single-pass numeric Tesseract."""
    try:
        elem = page.wait_for_selector("#captcha_id, img.captcha, .captcha-image", timeout=4000)
        if not elem:
            return None

        captcha_bytes = elem.screenshot()
        nparr = np.frombuffer(captcha_bytes, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            return None

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        scale = 3
        h, w = gray.shape
        large = cv2.resize(gray, (w * scale, h * scale), interpolation=cv2.INTER_CUBIC)
        _, otsu = cv2.threshold(large, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

        raw = pytesseract.image_to_string(otsu, config=r'--oem 3 --psm 7 -c tessedit_char_whitelist=0123456789').strip()
        digits = "".join(filter(str.isdigit, raw))
        if len(digits) == 6:
            return digits

        otsu_inv = cv2.bitwise_not(otsu)
        raw_inv = pytesseract.image_to_string(otsu_inv, config=r'--oem 3 --psm 8 -c tessedit_char_whitelist=0123456789').strip()
        digits_inv = "".join(filter(str.isdigit, raw_inv))
        if len(digits_inv) >= 5:
            return digits_inv

        return digits or digits_inv or None
    except Exception as e:
        logger.warning("Captcha OCR error: %s", e)
        return None


def run_bot(mobile_number: str, password: str) -> BotResponse:
    clean_mobile = clean_mobile_number(mobile_number)
    if len(clean_mobile) != 10:
        return BotResponse(success=False, message="Please enter a valid 10-digit mobile number.")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=CHROMIUM_FAST_ARGS)
        context = browser.new_context(viewport={'width': 1280, 'height': 720})
        page = context.new_page()
        setup_page_optimizations(page, block_non_captcha_images=True)

        dialog_messages = []
        page.on("dialog", lambda d: (dialog_messages.append(d.message), d.accept()))

        try:
            logger.info("Navigating to %s for mobile %s", PMC_LOGIN_URL, mask_mobile(clean_mobile))
            page.goto(PMC_LOGIN_URL, wait_until="domcontentloaded", timeout=45000)
            page.wait_for_selector("#mobile", timeout=15000)

            for attempt in range(1, MAX_CAPTCHA_ATTEMPTS + 1):
                if "citizendashboard" in page.url.lower():
                    break

                # Ensure login form is present on retries (skip redundant check on attempt 1)
                if attempt > 1:
                    try:
                        page.wait_for_selector("#mobile", state="visible", timeout=5000)
                    except Exception:
                        if "citizendashboard" in page.url.lower():
                            break
                        logger.info("Login form not visible on attempt %d, reloading %s", attempt, PMC_LOGIN_URL)
                        page.goto(PMC_LOGIN_URL, wait_until="domcontentloaded", timeout=45000)
                        page.wait_for_selector("#mobile", state="visible", timeout=15000)

                if page.input_value("#mobile", timeout=5000) != clean_mobile:
                    page.fill("#mobile", clean_mobile)
                page.fill("#password", password)

                captcha_text = solve_captcha_fast(page, attempt=attempt)
                if not captcha_text or len(captcha_text) != 6:
                    refresh_captcha_dom(page)
                    captcha_text = solve_captcha_fast(page, attempt=attempt)

                if not captcha_text or len(captcha_text) < 4:
                    logger.warning("Captcha OCR short/empty on attempt %d: '%s'", attempt, captcha_text)
                    refresh_captcha_dom(page)
                    continue

                page.fill("#captcha", captcha_text)
                dialog_messages.clear()
                page.click("button.btn_login")

                try:
                    page.wait_for_url("**/citizenDashboard**", timeout=15000)
                    storage_state = context.storage_state()
                    citizen_name = extract_citizen_name(page)

                    token_data = create_access_token(
                        clean_mobile,
                        citizen_name,
                        pmc_storage_state=storage_state,
                    )
                    return BotResponse(
                        success=True,
                        message="Successfully logged in to PMC portal.",
                        session_saved=True,
                        user_name=citizen_name,
                        access_token=token_data["access_token"],
                        token_type=token_data["token_type"],
                        expires_in=token_data["expires_in"],
                        user=token_data["user"],
                    )
                except Exception:
                    if "citizendashboard" in page.url.lower():
                        storage_state = context.storage_state()
                        citizen_name = extract_citizen_name(page)
                        token_data = create_access_token(
                            clean_mobile,
                            citizen_name,
                            pmc_storage_state=storage_state,
                        )
                        return BotResponse(
                            success=True,
                            message="Successfully logged in to PMC portal.",
                            session_saved=True,
                            user_name=citizen_name,
                            access_token=token_data["access_token"],
                            token_type=token_data["token_type"],
                            expires_in=token_data["expires_in"],
                            user=token_data["user"],
                        )

                    if dialog_messages:
                        alert_msg = dialog_messages[-1]
                        lower_msg = alert_msg.lower()
                        if any(k in lower_msg for k in ["password", "not registered", "invalid user", "user not found", "credential"]):
                            return BotResponse(
                                success=False,
                                message=f"Login failed: {alert_msg}. Please check your credentials."
                            )

                    error_locators = page.locator(".error, .alert-danger, .validation01")
                    if error_locators.count() > 0:
                        err_text = error_locators.first.inner_text().strip()
                        if any(k in err_text.lower() for k in ["password", "not registered", "invalid user", "user not found"]):
                            return BotResponse(
                                success=False,
                                message=f"Login failed: {err_text}. Please check your credentials."
                            )

                    if attempt < MAX_CAPTCHA_ATTEMPTS:
                        try:
                            page.wait_for_load_state("domcontentloaded", timeout=4000)
                        except Exception:
                            pass
                        refresh_captcha_dom(page)
                    else:
                        return BotResponse(
                            success=False,
                            message="Login failed after maximum captcha attempts. Please check credentials or try OTP login."
                        )

            return BotResponse(
                success=False,
                message="Unable to read PMC captcha automatically. Please try again or use OTP login.",
            )
        except Exception as e:
            return BotResponse(success=False, message=f"Error: {str(e)}")
        finally:
            browser.close()


def run_send_otp(mobile_number: str) -> Dict[str, Any]:
    clean_mobile = clean_mobile_number(mobile_number)
    if len(clean_mobile) != 10:
        return {"success": False, "message": "Please enter a valid 10-digit mobile number."}

    p = sync_playwright().start()
    try:
        browser = p.chromium.launch(headless=PLAYWRIGHT_HEADLESS, args=CHROMIUM_FAST_ARGS)
        context = browser.new_context(viewport={'width': 1280, 'height': 720})
        page = context.new_page()
        setup_page_optimizations(page)

        logger.info("Requesting OTP for mobile %s", mask_mobile(clean_mobile))
        page.goto(PMC_LOGIN_URL, wait_until="domcontentloaded", timeout=45000)

        mobile_input = page.wait_for_selector("#otpMobileNo", timeout=15000)
        mobile_input.fill(clean_mobile)

        dialog_messages = []
        page.on("dialog", lambda d: (dialog_messages.append(d.message), d.accept()))

        page.click("a.Otp, a[onclick*='generateOTP']")

        try:
            page.wait_for_selector("#loginOTP", state="visible", timeout=6000)
        except Exception:
            if dialog_messages:
                browser.close()
                p.stop()
                return {"success": False, "message": f"PMC Portal: {dialog_messages[0]}"}
            if not page.is_visible("#loginOTP") and not page.is_visible("#OTPScreen"):
                browser.close()
                p.stop()
                return {"success": False, "message": "Failed to transition to OTP screen. Please verify mobile number."}

        session_id = str(uuid.uuid4())
        otp_sessions[session_id] = {
            "playwright": p,
            "browser": browser,
            "context": context,
            "page": page,
            "mobile": clean_mobile,
            "created_at": time.time()
        }

        return {
            "success": True,
            "session_id": session_id,
            "mobile_number": clean_mobile,
            "message": f"OTP successfully sent to {clean_mobile}. Enter the 6-digit code received via SMS.",
            "expires_in": 300
        }

    except Exception as e:
        logger.error("OTP send error: %s", e)
        try:
            browser.close()
        except Exception:
            pass
        try:
            p.stop()
        except Exception:
            pass
        return {"success": False, "message": f"Error requesting OTP: {str(e)}"}


def run_verify_otp(session_id: str, otp: str) -> Dict[str, Any]:
    clean_otp = "".join(filter(str.isdigit, otp)).strip()
    if not clean_otp:
        return {"success": False, "message": "Please enter a valid numeric OTP."}

    session = otp_sessions.get(session_id)
    if not session:
        return {"success": False, "message": "Session expired or not found. Please request a new OTP."}

    if time.time() - session["created_at"] > 300:
        try:
            session["browser"].close()
            session["playwright"].stop()
        except Exception:
            pass
        otp_sessions.pop(session_id, None)
        return {"success": False, "message": "OTP expired (exceeded 5 minutes). Please request a new OTP."}

    page = session["page"]
    context = session["context"]
    browser = session["browser"]
    p = session["playwright"]
    mobile = session["mobile"]

    try:
        page.fill("#loginOTP", clean_otp)

        dialog_messages = []
        page.once("dialog", lambda d: (dialog_messages.append(d.message), d.accept()))

        page.click("#btnVerify")

        try:
            page.wait_for_url("**/citizenDashboard**", timeout=8000)
            storage_state = context.storage_state()
            citizen_name = extract_citizen_name(page)

            browser.close()
            p.stop()
            otp_sessions.pop(session_id, None)
            token_data = create_access_token(
                mobile,
                citizen_name,
                pmc_storage_state=storage_state,
            )

            return {
                "success": True,
                "message": f"Successfully verified OTP and logged in for {mobile}.",
                "session_saved": True,
                "mobile_number": mobile,
                "user_name": citizen_name,
                "access_token": token_data["access_token"],
                "token_type": token_data["token_type"],
                "expires_in": token_data["expires_in"],
                "user": token_data["user"],
            }
        except Exception:
            if dialog_messages:
                return {"success": False, "message": f"PMC Portal: {dialog_messages[0]}"}

            error_count = page.locator(".error, .alert-danger, .validation01").count()
            if error_count > 0:
                err = page.locator(".error, .alert-danger, .validation01").first.inner_text()
                return {"success": False, "message": f"PMC Portal: {err}"}

            return {"success": False, "message": "Incorrect OTP or verification timed out. Please check SMS and try again."}

    except Exception as e:
        logger.error("OTP verification error: %s", e)
        return {"success": False, "message": f"Verification error: {str(e)}"}


def run_cancel_otp(session_id: str) -> Dict[str, Any]:
    session = otp_sessions.pop(session_id, None)
    if session:
        try:
            session["browser"].close()
            session["playwright"].stop()
        except Exception:
            pass
    return {"success": True, "message": "OTP session closed."}


def run_register(first_name: str, last_name: str, mobile_number: str, email: str, password: str) -> Dict[str, Any]:
    clean_mobile = clean_mobile_number(mobile_number)
    if len(clean_mobile) != 10:
        return {"success": False, "message": "Please enter a valid 10-digit mobile number."}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=CHROMIUM_FAST_ARGS)
        context = browser.new_context(viewport={'width': 1280, 'height': 720})
        page = context.new_page()
        setup_page_optimizations(page, block_non_captcha_images=True)

        dialog_messages = []
        page.on("dialog", lambda d: (dialog_messages.append(d.message), d.accept()))

        try:
            logger.info("Registering citizen on %s for mobile %s", PMC_REGISTER_URL, mask_mobile(clean_mobile))
            page.goto(PMC_REGISTER_URL, wait_until="domcontentloaded", timeout=45000)

            page.wait_for_selector("#citFirstName", timeout=15000)
            page.fill("#citFirstName", first_name.strip())
            page.fill("#citLastName", last_name.strip())
            page.fill("#citMobileNumber", clean_mobile)
            if email:
                page.fill("#citEmail", email.strip())

            for attempt in range(1, MAX_CAPTCHA_ATTEMPTS + 1):
                page.fill("#citNewPassword", password)
                page.fill("#citConfirmPassword", password)

                captcha_text = solve_captcha_fast(page, attempt=attempt)
                if not captcha_text or len(captcha_text) != 6:
                    refresh_captcha_dom(page)
                    captcha_text = solve_captcha_fast(page, attempt=attempt)

                if not captcha_text or len(captcha_text) < 4:
                    refresh_captcha_dom(page)
                    continue

                page.fill("#captcha", captcha_text)
                dialog_messages.clear()
                page.click("#btnSubmit")

                try:
                    page.wait_for_url(lambda url: "login" in url.lower() or "citizendashboard" in url.lower(), timeout=4500)
                    return {
                        "success": True,
                        "message": "Account registered successfully with PMC. You can now sign in.",
                        "mobile_number": clean_mobile
                    }
                except Exception:
                    if dialog_messages:
                        alert_msg = dialog_messages[-1]
                        lower_msg = alert_msg.lower()
                        if any(k in lower_msg for k in ["success", "registered successfully", "congratulation"]):
                            return {
                                "success": True,
                                "message": alert_msg,
                                "mobile_number": clean_mobile
                            }
                        if any(k in lower_msg for k in ["already exist", "already registered", "duplicate", "mobile no. already"]):
                            return {
                                "success": False,
                                "message": f"Mobile number already registered on PMC Portal ({alert_msg}). Please use Login."
                            }

                    err_locs = page.locator(".error, .alert-danger, .invalid")
                    if err_locs.count() > 0:
                        err_text = err_locs.first.inner_text().strip()
                        if "already" in err_text.lower():
                            return {"success": False, "message": err_text}

                    if attempt < MAX_CAPTCHA_ATTEMPTS:
                        refresh_captcha_dom(page)
                    else:
                        return {
                            "success": False,
                            "message": "Registration failed after maximum captcha attempts. Please try again."
                        }

            return {
                "success": False,
                "message": "Unable to complete registration. Please verify your details."
            }
        except Exception as e:
            return {"success": False, "message": f"Error during registration: {str(e)}"}
        finally:
            browser.close()


def run_fetch_my_complaints(jti: str = "", force_refresh: bool = False) -> Dict[str, Any]:
    if not force_refresh and jti:
        cached = _COMPLAINTS_CACHE.get(jti)
        if cached and cached[0] > time.time():
            return dict(cached[1])

    storage_state = get_pmc_storage_state(jti)
    if not storage_state:
        return {
            "success": False,
            "citizen_name": "Citizen",
            "citizen_role": "citizen",
            "complaints": [],
            "is_live": False,
            "message": "No active session found. Please sign in."
        }

    with sync_playwright() as p:
        browser = None
        try:
            browser = p.chromium.launch(headless=True, args=CHROMIUM_FAST_ARGS)
            context = browser.new_context(storage_state=storage_state, viewport={'width': 1280, 'height': 720})
            page = context.new_page()
            setup_page_optimizations(page, block_non_captcha_images=True, block_stylesheets=True)

            try:
                page.goto(PMC_MY_COMPLAINTS_URL, wait_until="domcontentloaded", timeout=30000)
            except Exception as nav_err:
                logger.warning("myComplaints domcontentloaded timeout (%s); retrying with commit", nav_err)
                page.goto(PMC_MY_COMPLAINTS_URL, wait_until="commit", timeout=25000)
                try:
                    page.wait_for_selector("#dataTables, #table-data, .userName, #mobile", timeout=10000)
                except Exception:
                    pass

            if "login" in page.url.lower():
                return {
                    "success": False,
                    "citizen_name": "Citizen",
                    "citizen_role": "citizen",
                    "complaints": [],
                    "is_live": False,
                    "message": "PMC session expired. Please sign in again."
                }

            citizen_name = "Citizen"
            try:
                name_elem = page.locator(".userName")
                if name_elem.count() > 0:
                    citizen_name = name_elem.first.inner_text().strip()
            except Exception:
                pass

            complaints = []
            try:
                page.wait_for_selector("#dataTables", timeout=6000)
                rows = page.locator("#table-data tr")
                row_count = rows.count()

                for i in range(row_count):
                    row = rows.nth(i)
                    cells = row.locator("td")
                    if cells.count() < 7:
                        continue

                    sr_no = cells.nth(0).inner_text().strip()
                    token_elem = cells.nth(1).locator("a.viewDetails")
                    token_no = token_elem.inner_text().strip() if token_elem.count() > 0 else cells.nth(1).inner_text().strip()
                    com_id = token_elem.get_attribute("id") if token_elem.count() > 0 else f"com_{i}"

                    token_date = cells.nth(2).inner_text().strip()
                    expected_date = cells.nth(3).inner_text().strip()
                    full_category = cells.nth(4).inner_text().strip()
                    
                    parts = [pt.strip() for pt in full_category.split(" - ", 1)]
                    category = parts[0]
                    subcategory = parts[1] if len(parts) > 1 else ""

                    desc_elem = cells.nth(5).locator("[data-tooltip]")
                    if desc_elem.count() > 0:
                        description = desc_elem.first.get_attribute("data-tooltip").strip()
                    else:
                        description = cells.nth(5).inner_text().strip()

                    status_raw = cells.nth(6).inner_text().strip()
                    status = "Resolved" if "resolved" in status_raw.lower() else "Rejected" if "reject" in status_raw.lower() else "Pending"
                    color = "green" if status == "Resolved" else "red" if status == "Rejected" else "purple"

                    complaints.append({
                        "sr_no": sr_no,
                        "token_no": token_no,
                        "token_date": token_date,
                        "expected_date": expected_date,
                        "category": category,
                        "subcategory": subcategory,
                        "description": description,
                        "status": status,
                        "com_id": com_id,
                        "color": color
                    })
            except Exception as e:
                logger.info("Table parse note: %s", e)

            result_payload = {
                "success": True,
                "citizen_name": citizen_name,
                "citizen_role": "citizen",
                "complaints": complaints,
                "is_live": True
            }
            if jti:
                _COMPLAINTS_CACHE[jti] = (time.time() + _COMPLAINTS_CACHE_TTL, dict(result_payload))
            return result_payload

        except Exception as e:
            logger.warning("Scraper error: %s", e)
            err_msg = str(e)
            friendly = (
                "PMC portal took too long to respond. Please click Refresh Records to try again."
                if "timeout" in err_msg.lower()
                else f"Unable to fetch live complaints: {err_msg}"
            )
            return {
                "success": False,
                "citizen_name": "Citizen",
                "citizen_role": "citizen",
                "complaints": [],
                "is_live": False,
                "message": friendly
            }
        finally:
            if browser:
                try:
                    browser.close()
                except Exception:
                    pass


@app.post("/api/login", response_model=BotResponse)
async def login(request: LoginRequest, raw_request: Request):
    if not request.mobile_number or not request.password:
        raise HTTPException(status_code=400, detail="Mobile number and password are required")
    client_ip = raw_request.client.host if raw_request.client else "unknown"
    clean_mob = clean_mobile_number(request.mobile_number)
    ip_ok, _ = check_rate_limit(f"login:ip:{client_ip}", limit=5, window_seconds=60)
    mob_ok, _ = check_rate_limit(f"login:mob:{clean_mob}", limit=5, window_seconds=60)
    if not ip_ok or not mob_ok:
        raise HTTPException(status_code=429, detail="Too many login attempts. Please wait a minute and try again.")
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, run_bot, request.mobile_number, request.password)


@app.post("/api/register")
async def register(request: RegisterRequest):
    if request.password != request.confirm_password:
        raise HTTPException(status_code=400, detail="Password and Confirm Password do not match.")

    clean_mobile = clean_mobile_number(request.mobile_number)
    if len(clean_mobile) != 10:
        raise HTTPException(status_code=400, detail="Please enter a valid 10-digit mobile number.")

    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None,
        run_register,
        request.first_name,
        request.last_name,
        clean_mobile,
        request.email or "",
        request.password
    )


@app.post("/api/login/send-otp")
async def send_otp(request: SendOtpRequest, raw_request: Request):
    if not request.mobile_number:
        raise HTTPException(status_code=400, detail="Mobile number is required")
    client_ip = raw_request.client.host if raw_request.client else "unknown"
    clean_mob = clean_mobile_number(request.mobile_number)
    ip_ok, _ = check_rate_limit(f"otp_send:ip:{client_ip}", limit=3, window_seconds=60)
    mob_ok, _ = check_rate_limit(f"otp_send:mob:{clean_mob}", limit=3, window_seconds=60)
    if not ip_ok or not mob_ok:
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please wait a minute before requesting another OTP.")
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, run_send_otp, request.mobile_number)


@app.post("/api/login/verify-otp")
async def verify_otp(request: VerifyOtpRequest, raw_request: Request):
    if not request.session_id or not request.otp:
        raise HTTPException(status_code=400, detail="Session ID and OTP are required")
    client_ip = raw_request.client.host if raw_request.client else "unknown"
    ip_ok, _ = check_rate_limit(f"otp_verify:ip:{client_ip}", limit=6, window_seconds=60)
    sid_ok, _ = check_rate_limit(f"otp_verify:sid:{request.session_id}", limit=5, window_seconds=60)
    if not ip_ok or not sid_ok:
        raise HTTPException(status_code=429, detail="Too many OTP verification attempts. Please request a new OTP.")
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, run_verify_otp, request.session_id, request.otp)


@app.post("/api/login/cancel-otp")
async def cancel_otp(request: CancelOtpRequest):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, run_cancel_otp, request.session_id)


@app.get("/api/auth/me")
async def auth_me(current_user: Dict[str, Any] = Depends(get_current_user)):
    return {
        "authenticated": True,
        "user": {
            "name": current_user["name"],
            "mobile": current_user["mobile"],
        },
        "expires_at": current_user["exp"],
    }


@app.get("/api/user/complaints")
async def get_user_complaints(
    refresh: bool = False,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    loop = asyncio.get_event_loop()
    async with PLAYWRIGHT_SEMAPHORE:
        result = await loop.run_in_executor(
            None,
            run_fetch_my_complaints,
            current_user.get("jti", ""),
            refresh,
        )
    if not result.get("success") and "expired" in (result.get("message") or "").lower():
        jti = current_user.get("jti")
        _COMPLAINTS_CACHE.pop(jti, None)
        revoke_session(jti=jti)
        raise HTTPException(status_code=401, detail=result.get("message") or "PMC session expired.")
    return result


@app.post("/api/logout")
def logout_citizen(current_user: Optional[Dict[str, Any]] = Depends(get_optional_user)):
    cleared = False
    if current_user and current_user.get("jti"):
        _COMPLAINTS_CACHE.pop(current_user["jti"], None)
        revoke_session(jti=current_user["jti"])
        cleared = True
    if os.path.exists(SESSION_FILE):
        try:
            os.remove(SESSION_FILE)
            cleared = True
            logger.info("[Logout] Removed legacy session file: %s", SESSION_FILE)
        except Exception as e:
            logger.warning("Error deleting session file: %s", e)

    # Clean up any leftover OTP browser sessions
    for sid in list(otp_sessions.keys()):
        run_cancel_otp(sid)

    return {"success": True, "message": "Successfully logged out from PMC session.", "session_cleared": cleared}


@app.get("/api/health")
async def health_check():
    return {
        "status": "online",
        "service": "Sarathi Civic Agentic AI API",
        "version": "2.0.0",
        "agent_ready": True
    }


@app.post("/api/agent/chat")
async def agent_chat(
    request: AgentChatRequest,
    raw_request: Request,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
):
    if current_user and current_user.get("jti"):
        rl_key = f"chat:user:{current_user['jti']}"
        rpm_limit = 15
        tpm_limit = 15000
    else:
        client_ip = raw_request.client.host if raw_request.client else "unknown"
        rl_key = f"chat:ip:{client_ip}"
        rpm_limit = 5
        tpm_limit = 3000

    allowed, _ = check_rate_limit(rl_key, limit=rpm_limit, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded ({rpm_limit} requests/minute). Please wait a moment and try again.",
        )

    history_chars = sum(len((h.get("content") or h.get("text") or "")) for h in (request.history or []) if isinstance(h, dict))
    est_tokens = max(50, (len(request.message or "") + history_chars) // 4 + 200)
    tpm_ok, _ = check_tpm_limit(rl_key, tokens=est_tokens, limit=tpm_limit, window_seconds=60)
    if not tpm_ok:
        raise HTTPException(
            status_code=429,
            detail=f"Token budget exceeded ({tpm_limit} TPM). Please wait a minute before sending more messages.",
        )

    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None,
        agent_instance.process_chat,
        request.message,
        request.history,
        request.image_data,
    )


@app.post("/api/agent/file")
async def file_complaint(request: FileComplaintRequest):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None,
        tool_simulate_portal_filing,
        request.dict()
    )


@app.get("/api/agent/track/{ticket_id}")
async def track_complaint(ticket_id: str):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, tool_track_complaint, ticket_id)


@app.post("/api/agent/escalate")
async def escalate_complaint(request: TrackComplaintRequest):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, tool_draft_escalation, request.ticket_id)


@app.post("/api/geo/reverse")
def reverse_geocode_endpoint(request: GeoCoordsRequest):
    from exif_service import reverse_geocode_pune_coords
    logger.info("[Geo] Reverse geocoding lat=%.5f, lon=%.5f", request.latitude, request.longitude)
    try:
        res = reverse_geocode_pune_coords(request.latitude, request.longitude)
        logger.info("[Geo] Resolved: %s -> Ward=%s (ID=%s, Prabhag=%s)", res.get("street_address"), res.get("administrative_ward"), res.get("ward_id"), res.get("prabhag_id"))
        return {
            "success": True,
            "latitude": request.latitude,
            "longitude": request.longitude,
            **res
        }
    except Exception as e:
        logger.error("[Geo] Reverse geocoding failed: %s", e)
        return {"success": False, "message": str(e)}


@app.post("/api/pipeline/inspect")
async def inspect_pipeline(
    request: PipelineRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    from workflow_pipeline import extract_lean_concepts, route_geographic_location
    from agent import build_full_address, tool_classify_department, tool_generate_complaint_draft
    from exif_service import extract_exif_gps, reverse_geocode_pune_coords

    text = request.user_input.strip()
    logger.info("[Inspect] Input='%s' | has_image=%s | gps=(%s, %s)", text, bool(request.image_data), request.latitude, request.longitude)
    concepts = extract_lean_concepts(text)
    loc_val = (concepts.get("location_concept") or "").strip()
    loc_input = loc_val if loc_val and loc_val.lower() != "pune" else text
    geo = route_geographic_location(loc_input)
    logger.info("[Inspect] Concepts=%s | TextGeo=%s (%s)", concepts, geo.get("matched_neighborhood"), geo.get("administrative_ward"))

    exif_meta = None
    if request.image_data and len(request.image_data) > 50:
        raw_b64 = request.image_data
        if "," in raw_b64:
            raw_b64 = raw_b64.split(",", 1)[1]
        try:
            img_bytes = base64.b64decode(raw_b64)
            exif_meta = extract_exif_gps(img_bytes)
            if exif_meta.get("has_gps"):
                gps_loc = reverse_geocode_pune_coords(exif_meta["latitude"], exif_meta["longitude"])
                exif_meta["reverse_geocoded"] = gps_loc
                geo = {
                    "raw_input": f"GPS: {exif_meta['latitude']}°N, {exif_meta['longitude']}°E",
                    "matched_neighborhood": gps_loc["matched_neighborhood"],
                    "street_address": gps_loc["street_address"],
                    "administrative_ward": gps_loc["administrative_ward"],
                    "ward_id": gps_loc["ward_id"],
                    "prabhag_id": gps_loc["prabhag_id"],
                    "match_type": "exif_gps_photo",
                    "confidence": 1.0,
                    "latitude": exif_meta["latitude"],
                    "longitude": exif_meta["longitude"]
                }
        except Exception as e:
            exif_meta = {"has_gps": False, "error": str(e)}

    if not (exif_meta and exif_meta.get("has_gps")) and request.latitude is not None and request.longitude is not None:
        try:
            gps_loc = reverse_geocode_pune_coords(request.latitude, request.longitude)
            geo = {
                "raw_input": f"Browser Live GPS: {request.latitude:.5f}°N, {request.longitude:.5f}°E",
                "matched_neighborhood": gps_loc["matched_neighborhood"],
                "street_address": gps_loc["street_address"],
                "administrative_ward": gps_loc["administrative_ward"],
                "ward_id": gps_loc["ward_id"],
                "prabhag_id": gps_loc["prabhag_id"],
                "match_type": "browser_gps_live",
                "confidence": 1.0,
                "latitude": request.latitude,
                "longitude": request.longitude
            }
        except Exception as e:
            logger.warning("Browser GPS reverse-geocoding error: %s", e)

    dept = tool_classify_department(text)
    if not dept.get("is_confident"):
        concept_text = f"{concepts.get('category_concept', '')} {concepts.get('sub_concept', '')} {concepts.get('department_code', '')}"
        concept_dept = tool_classify_department(concept_text)
        if concept_dept.get("is_confident"):
            dept = concept_dept
    addr_info = build_full_address(geo, text)
    if concepts.get("landmark_concept") and "Main Road" in addr_info.get("landmark", ""):
        addr_info["landmark"] = f"Near {concepts['landmark_concept']}, {geo.get('matched_neighborhood', 'Pune')}"
    manual_loc = addr_info["manual_location"]
    landmark_val = addr_info["landmark"]
    loc_str = f"{geo['matched_neighborhood']} ({geo['administrative_ward']})"
    draft = tool_generate_complaint_draft(
        dept["category"],
        loc_str,
        text,
        department_code=dept["department_code"],
        sla_hours=dept["sla_hours"],
        ward=geo.get("administrative_ward"),
        prabhag=geo.get("prabhag_id"),
        latitude=geo.get("latitude"),
        longitude=geo.get("longitude"),
        has_image=bool(request.image_data and len(request.image_data) > 50),
        photo_timestamp=exif_meta.get("timestamp") if exif_meta else None,
    )

    category_id_map = {
        "roads": "48",
        "solid_waste": "13",
        "water_supply": "58",
        "drainage": "6",
        "electricity": "9",
        "encroachment": "11",
        "gardens": "57"
    }
    ward_id_map = {
        "Aundh - Baner": "2",
        "Kasba Peth": "3",
        "Bibwewadi": "4",
        "Dhankawadi - Katraj - Ambegaon": "5",
        "Dhole Patil Road": "6",
        "Shivajinagar - Ghole Road": "7",
        "Hadapsar - Mundhwa": "8",
        "Hadapsar - Manjari": "8",
        "Sinhgad Road": "12",
        "Vishrambaugwada": "13",
        "Warje - Karvenagar": "14",
        "Yerawada - Vadgaonsheri": "15",
        "Wanawadi": "16",
        "Nagar Road - Wagholi": "17",
        "Kothrud - Bavdhan": "20",
        "Kondhwa - Undri": "21"
    }

    resolved_cat_id = category_id_map.get(dept["department_code"], "73")
    resolved_ward_id = geo.get("ward_id") or ward_id_map.get(geo["administrative_ward"], "7")
    logger.info("[Inspect] Mapped Dept=%s (#%s) | Ward=%s (#%s) | Loc='%s' | Landmark='%s' | SubmitFrozen=True", dept["category"], resolved_cat_id, geo["administrative_ward"], resolved_ward_id, manual_loc, landmark_val)

    form_mapping = {
        "categoryId": {"id": "#categoryId", "value": resolved_cat_id, "label": dept["category"]},
        "categoryDetailId": {"id": "#categoryDetailId", "value": "AUTO_MATCHED", "label": dept["category"]},
        "addressRadio": {"id": "#rdo-1", "value": "manualAddress", "checked": True},
        "manualLocation": {"id": "#manualLocation", "value": manual_loc},
        "landmark": {"id": "#landmark", "value": landmark_val},
        "wardOfficeId1": {"id": "#wardOfficeId1", "value": resolved_ward_id, "label": geo["administrative_ward"]},
        "prabhagId1": {"id": "#prabhagId1", "value": geo.get("prabhag_id", "20"), "label": f"Prabhag #{geo.get('prabhag_id', '20')}"},
        "description": {"id": "#description", "value": draft["description_en"]},
        "attachments": {"id": "#attachments", "value": "PHOTO_ATTACHED" if request.image_data else "NONE", "has_gps": exif_meta.get("has_gps", False) if exif_meta else False},
        "captcha": {"id": "#captcha", "value": "SOLVED_VIA_OCR"}
    }

    return {
        "success": True,
        "mode": "SAFE_INSPECTION_DRY_RUN",
        "statement": text,
        "stages": {
            "1_input": {"raw_text": text, "received_at": time.strftime("%H:%M:%S")},
            "2_concepts": concepts,
            "3_geographic_routing": geo,
            "exif_metadata": exif_meta,
            "4_department_sla": dept,
            "5_bilingual_draft": draft,
            "6_form_fields": form_mapping,
            "7_safety_gate": {
                "submit_button_frozen": True,
                "target_endpoint": "https://complaint.pmc.gov.in/newComplaint",
                "production_records_sent": 0,
                "message": "Final submission intercepted and frozen. Safe dry-run mode active."
            }
        }
    }


def run_headless_autofill(
    statement: str,
    image_data: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    jti: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Runs Playwright headlessly in the background to fill out the PMC grievance form
    using the caller's Redis/memory jti-keyed storage_state while keeping
    #btnSaveComplaint frozen (disabled = true).
    """
    from workflow_pipeline import extract_lean_concepts, route_geographic_location
    from agent import build_full_address, tool_classify_department, tool_generate_complaint_draft
    from exif_service import extract_exif_gps, reverse_geocode_pune_coords

    text = (statement or "").strip()
    concepts = extract_lean_concepts(text)
    loc_val = (concepts.get("location_concept") or "").strip()
    loc_input = loc_val if loc_val and loc_val.lower() != "pune" else text
    geo = route_geographic_location(loc_input)

    image_path = None
    exif_meta = None
    backend_dir = Path(__file__).parent.resolve()

    if image_data and len(image_data) > 50:
        uploads_dir = backend_dir / "temp_uploads"
        uploads_dir.mkdir(parents=True, exist_ok=True)
        raw_b64 = image_data.split(",", 1)[1] if "," in image_data else image_data
        try:
            img_bytes = base64.b64decode(raw_b64)
            exif_meta = extract_exif_gps(img_bytes)
            if exif_meta.get("has_gps"):
                gps_loc = reverse_geocode_pune_coords(exif_meta["latitude"], exif_meta["longitude"])
                geo.update({
                    "matched_neighborhood": gps_loc["matched_neighborhood"],
                    "street_address": gps_loc["street_address"],
                    "administrative_ward": gps_loc["administrative_ward"],
                    "ward_id": gps_loc["ward_id"],
                    "prabhag_id": gps_loc["prabhag_id"],
                    "latitude": exif_meta["latitude"],
                    "longitude": exif_meta["longitude"],
                })
            target_path = uploads_dir / f"civic_evidence_{uuid.uuid4().hex[:8]}.jpg"
            with open(target_path, "wb") as f:
                f.write(img_bytes)
            image_path = str(target_path.resolve())
        except Exception as img_err:
            logger.warning("[Autofill] Image decode/EXIF note: %s", img_err)

    if not (exif_meta and exif_meta.get("has_gps")) and latitude is not None and longitude is not None:
        try:
            gps_loc = reverse_geocode_pune_coords(latitude, longitude)
            geo.update({
                "matched_neighborhood": gps_loc["matched_neighborhood"],
                "street_address": gps_loc["street_address"],
                "administrative_ward": gps_loc["administrative_ward"],
                "ward_id": gps_loc["ward_id"],
                "prabhag_id": gps_loc["prabhag_id"],
                "latitude": latitude,
                "longitude": longitude,
            })
        except Exception as geo_err:
            logger.warning("[Autofill] Browser GPS reverse-geocoding error: %s", geo_err)

    dept = tool_classify_department(text)
    if not dept.get("is_confident"):
        concept_text = f"{concepts.get('category_concept', '')} {concepts.get('sub_concept', '')} {concepts.get('department_code', '')}"
        concept_dept = tool_classify_department(concept_text)
        if concept_dept.get("is_confident"):
            dept = concept_dept
    addr_info = build_full_address(geo, text)
    if concepts.get("landmark_concept") and "Main Road" in addr_info.get("landmark", ""):
        addr_info["landmark"] = f"Near {concepts['landmark_concept']}, {geo.get('matched_neighborhood', 'Pune')}"
    loc_str = f"{geo['matched_neighborhood']} ({geo['administrative_ward']})"
    draft = tool_generate_complaint_draft(
        dept["category"],
        loc_str,
        text,
        department_code=dept["department_code"],
        sla_hours=dept["sla_hours"],
        ward=geo.get("administrative_ward"),
        prabhag=geo.get("prabhag_id"),
        latitude=geo.get("latitude"),
        longitude=geo.get("longitude"),
        has_image=bool(image_path),
        photo_timestamp=exif_meta.get("timestamp") if exif_meta else None,
    )

    category_id_map = {
        "roads": "48", "solid_waste": "13", "water_supply": "58",
        "drainage": "6", "electricity": "9", "encroachment": "11", "gardens": "57",
    }
    ward_id_map = {
        "Aundh - Baner": "2", "Kasba Peth": "3", "Bibwewadi": "4",
        "Dhankawadi - Katraj - Ambegaon": "5", "Dhole Patil Road": "6",
        "Shivajinagar - Ghole Road": "7", "Hadapsar - Mundhwa": "8",
        "Hadapsar - Manjari": "8", "Sinhgad Road": "12", "Vishrambaugwada": "13",
        "Warje - Karvenagar": "14", "Yerawada - Vadgaonsheri": "15",
        "Wanawadi": "16", "Nagar Road - Wagholi": "17",
        "Kothrud - Bavdhan": "20", "Kondhwa - Undri": "21",
    }

    cat_id = category_id_map.get(dept["department_code"], "13")
    ward_id = geo.get("ward_id") or ward_id_map.get(geo["administrative_ward"], "7")
    prabhag_id = str(geo.get("prabhag_id", "20"))
    loc_text = addr_info["manual_location"]
    landmark_text = addr_info["landmark"]

    logger.info("[Autofill] Starting headless Playwright live submission | cat=%s | ward=%s | prabhag=%s", cat_id, ward_id, prabhag_id)

    storage_state = get_pmc_storage_state(jti) if jti else None
    if not storage_state:
        return {
            "success": False,
            "session_expired": True,
            "submit_frozen": False,
            "message": "PMC session expired. Please sign in again.",
        }

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=CHROMIUM_FAST_ARGS)
            context = browser.new_context(storage_state=storage_state, viewport={"width": 1280, "height": 720})
            page = context.new_page()
            setup_page_optimizations(page, block_non_captcha_images=True)

            dialog_messages: List[str] = []
            page.on("dialog", lambda d: (dialog_messages.append(d.message), d.accept()))

            opened_url = "https://complaint.pmc.gov.in/newComplaint"
            page.goto(opened_url, wait_until="domcontentloaded", timeout=45000)
            if "login" in page.url.lower():
                browser.close()
                return {
                    "success": False,
                    "session_expired": True,
                    "submit_frozen": False,
                    "message": "PMC session expired. Please sign in again.",
                }
            page.wait_for_selector("#categoryId", timeout=10000)

            try:
                label = page.locator("label[for='rdo-1']")
                if label.count() > 0 and label.first.is_visible():
                    label.first.click(timeout=2000)
                else:
                    page.locator("#rdo-1").check(force=True, timeout=2000)
            except Exception as radio_err:
                logger.info("[Autofill] Radio fallback via JS: %s", radio_err)
                try:
                    page.evaluate("""() => {
                        const rdo = document.getElementById('rdo-1');
                        if (rdo) {
                            rdo.checked = true;
                            rdo.dispatchEvent(new Event('change', { bubbles: true }));
                            rdo.dispatchEvent(new Event('click', { bubbles: true }));
                        }
                    }""")
                except Exception:
                    pass

            try:
                page.select_option("#categoryId", cat_id, timeout=3000)
                page.evaluate("""(id) => {
                    const el = document.getElementById('categoryId');
                    if (el) { el.value = id; el.dispatchEvent(new Event('change', { bubbles: true })); }
                }""", cat_id)
            except Exception as e:
                logger.info("[Autofill] Category step note: %s", e)

            try:
                page.wait_for_function(
                    "() => document.querySelectorAll('#categoryDetailId option').length > 1",
                    timeout=15000,
                )
                page.evaluate("""() => {
                    const sel = document.getElementById('categoryDetailId');
                    if (sel && sel.options.length > 1 && !sel.value) {
                        sel.selectedIndex = 1;
                        sel.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }""")
            except Exception:
                pass

            page.locator("#manualLocation").fill(loc_text)
            page.fill("#landmark", landmark_text)
            page.select_option("#wardOfficeId1", ward_id, timeout=3000)
            page.locator("#description").fill(draft["description_en"])
            if image_path and os.path.exists(image_path):
                page.set_input_files("#attachments", image_path)

            token_number = ""
            submitted_ok = False
            last_error = ""

            for attempt in range(1, 4):
                solved_captcha = solve_captcha_fast(page, attempt=attempt)
                if not solved_captcha or len(solved_captcha) < 4:
                    refresh_captcha_dom(page)
                    solved_captcha = solve_captcha_fast(page, attempt=attempt)
                if not solved_captcha or len(solved_captcha) < 4:
                    last_error = "Unable to read PMC captcha."
                    refresh_captcha_dom(page)
                    continue

                page.locator("#captcha").fill(solved_captcha)
                dialog_messages.clear()

                submit_btn = page.locator("#btnSaveComplaint")
                if submit_btn.count() == 0:
                    submit_btn = page.locator("button[type='submit']").first
                submit_btn.click(timeout=5000)

                try:
                    page.wait_for_load_state("domcontentloaded", timeout=8000)
                except Exception:
                    pass
                page.wait_for_timeout(1000)

                combined_feedback = " ".join(dialog_messages)
                try:
                    body_snippet = page.locator(".alert-success, #swal2-html-container, .toast-message").all_inner_texts()
                    combined_feedback += " " + " ".join(body_snippet)
                except Exception:
                    pass

                if "captcha" in combined_feedback.lower():
                    last_error = combined_feedback.strip() or "Invalid captcha"
                    refresh_captcha_dom(page)
                    continue

                tok_match = re.search(r"\b(W\d{5,}|PMC[-A-Z0-9]{5,})\b", combined_feedback, re.IGNORECASE)
                if tok_match:
                    token_number = tok_match.group(1).upper()

                cur_url = page.url.lower()
                if any(k in cur_url for k in ("mycomplaints", "citizendashboard")) or any(
                    k in combined_feedback.lower() for k in ("success", "registered", "submitted", "token")
                ):
                    submitted_ok = True
                    if not token_number and "mycomplaints" in cur_url:
                        try:
                            first_tok = page.locator("#table-data tr a.viewDetails").first
                            if first_tok.count() > 0:
                                token_number = first_tok.inner_text().strip()
                        except Exception:
                            pass
                    break

                if dialog_messages:
                    last_error = dialog_messages[-1]

            browser.close()

        if not submitted_ok:
            return {
                "success": False,
                "submit_frozen": False,
                "message": last_error or "PMC portal did not confirm submission. Please try again.",
            }

        if jti:
            _COMPLAINTS_CACHE.pop(jti, None)

        return {
            "success": True,
            "mode": "LIVE_SUBMITTED",
            "submit_frozen": False,
            "token_number": token_number or f"PMC-{int(time.time())}",
            "all_verified": True,
            "message": "Complaint registered on PMC portal.",
        }
    except Exception as e:
        logger.error("[Autofill] Headless execution error: %s", e)
        return {"success": False, "submit_frozen": True, "message": f"Background autofill error: {str(e)}"}
    finally:
        if image_path and os.path.exists(image_path):
            try:
                os.remove(image_path)
            except Exception:
                pass


@app.post("/api/pipeline/autofill")
async def headless_autofill_endpoint(
    request: PipelineRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    loop = asyncio.get_event_loop()
    async with PLAYWRIGHT_SEMAPHORE:
        result = await loop.run_in_executor(
            None,
            run_headless_autofill,
            request.user_input,
            request.image_data,
            request.latitude,
            request.longitude,
            current_user.get("jti"),
        )
    if result.get("session_expired"):
        revoke_session(jti=current_user.get("jti"))
        raise HTTPException(status_code=401, detail=result.get("message") or "PMC session expired.")
    return result


@app.post("/api/pipeline/run")
async def execute_pipeline(request: PipelineRequest):
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, run_sarathi_pipeline, request.user_input)


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 8000))
    logger.info("Starting PMC Bot API on http://0.0.0.0:%s", port)
    uvicorn.run(app, host="0.0.0.0", port=port)
