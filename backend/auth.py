import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import uuid
from typing import Any, Dict, Optional, Tuple

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

try:
    import redis  # type: ignore
    REDIS_LIB_AVAILABLE = True
except ImportError:
    redis = None
    REDIS_LIB_AVAILABLE = False

logger = logging.getLogger("sarathi_auth")

_JWT_SECRET = os.getenv("JWT_SECRET") or secrets.token_hex(32)
JWT_ALGORITHM = "HS256"
JWT_EXPIRY_SECONDS = int(os.getenv("JWT_EXPIRY_SECONDS", str(60 * 60 * 12)))  # 12 hours
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

# Process-local fallback stores used ONLY when Redis is unavailable in local dev.
_MEM_SESSIONS: Dict[str, Dict[str, Any]] = {}
_MEM_PMC_STATES: Dict[str, str] = {}
_MEM_RATE_LIMITS: Dict[str, list] = {}

bearer_scheme = HTTPBearer(auto_error=False)


def _build_fernet() -> Fernet:
    raw_secret = os.getenv("SESSION_ENCRYPTION_KEY") or f"sarathi-pmc-state:{_JWT_SECRET}"
    digest = hashlib.sha256(raw_secret.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


_STATE_CIPHER = _build_fernet()


def mask_mobile(mobile: str) -> str:
    """Mask mobile number for logs, keeping only the last 4 digits (e.g. ******0176)."""
    digits = "".join(ch for ch in (mobile or "") if ch.isdigit())
    if len(digits) <= 4:
        return "****"
    return ("*" * (len(digits) - 4)) + digits[-4:]


def _init_redis_client():
    if not REDIS_LIB_AVAILABLE:
        logger.warning("redis package not installed; using in-memory jti-keyed session store.")
        return None
    try:
        client = redis.Redis.from_url(
            REDIS_URL,
            decode_responses=True,
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
        client.ping()
        logger.info("Connected to Redis session store (%s)", REDIS_URL)
        return client
    except Exception as exc:
        logger.warning("Redis unavailable (%s); using in-memory jti-keyed session store.", exc)
        return None


_redis_client = _init_redis_client()


def _session_key(jti: str) -> str:
    return f"sarathi:session:{jti}"


def _pmc_state_key(jti: str) -> str:
    return f"sarathi:pmc_state:{jti}"


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def save_pmc_storage_state(
    jti: str,
    storage_state: Dict[str, Any],
    expires_in: int = JWT_EXPIRY_SECONDS,
) -> None:
    """Encrypt and persist Playwright storage_state keyed by `jti` in Redis (or memory fallback)."""
    if not jti or not isinstance(storage_state, dict):
        return
    encrypted = _STATE_CIPHER.encrypt(json.dumps(storage_state).encode("utf-8")).decode("ascii")
    if _redis_client is not None:
        try:
            _redis_client.setex(_pmc_state_key(jti), expires_in, encrypted)
            return
        except Exception as exc:
            logger.warning("Redis setex pmc_state failed (%s); falling back to memory.", exc)
    _MEM_PMC_STATES[jti] = encrypted


def get_pmc_storage_state(jti: str) -> Optional[Dict[str, Any]]:
    """Retrieve and decrypt Playwright storage_state for `jti` from Redis (or memory fallback)."""
    if not jti:
        return None
    encrypted: Optional[str] = None
    if _redis_client is not None:
        try:
            encrypted = _redis_client.get(_pmc_state_key(jti))
        except Exception as exc:
            logger.warning("Redis get pmc_state failed (%s); checking memory.", exc)
    if encrypted is None:
        encrypted = _MEM_PMC_STATES.get(jti)
    if not encrypted:
        return None
    try:
        decrypted = _STATE_CIPHER.decrypt(encrypted.encode("ascii")).decode("utf-8")
        return json.loads(decrypted)
    except (InvalidToken, Exception) as exc:
        logger.warning("Failed to decrypt PMC storage_state for jti=%s (%s)", jti[:8], exc)
        return None


def _store_session(jti: str, session_data: Dict[str, Any], expires_in: int) -> None:
    if _redis_client is not None:
        try:
            _redis_client.setex(_session_key(jti), expires_in, json.dumps(session_data))
            return
        except Exception as exc:
            logger.warning("Redis setex session failed (%s); falling back to memory.", exc)
    _MEM_SESSIONS[jti] = session_data


def _get_session(jti: str) -> Optional[Dict[str, Any]]:
    if not jti:
        return None
    if _redis_client is not None:
        try:
            raw = _redis_client.get(_session_key(jti))
            return json.loads(raw) if raw else None
        except Exception as exc:
            logger.warning("Redis get session failed (%s); checking memory.", exc)
    return _MEM_SESSIONS.get(jti)


def create_access_token(
    mobile: str,
    name: str,
    expires_in: int = JWT_EXPIRY_SECONDS,
    pmc_storage_state: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Create a signed HS256 JWT and store both session metadata and PMC state keyed by jti."""
    now = int(time.time())
    jti = uuid.uuid4().hex
    exp = now + expires_in

    header = {"alg": JWT_ALGORITHM, "typ": "JWT"}
    payload = {
        "sub": mobile,
        "name": name or "Citizen",
        "jti": jti,
        "iat": now,
        "exp": exp,
    }

    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = hmac.new(_JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    token = f"{header_b64}.{payload_b64}.{_b64url_encode(signature)}"

    session_data = {
        "mobile": mobile,
        "name": name or "Citizen",
        "iat": now,
        "exp": exp,
    }
    ttl = max(1, expires_in)
    _store_session(jti, session_data, ttl)
    if pmc_storage_state is not None:
        save_pmc_storage_state(jti, pmc_storage_state, ttl)

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": expires_in,
        "expires_at": exp,
        "jti": jti,
        "user": {"mobile": mobile, "name": name or "Citizen"},
    }


def decode_and_verify_token(token: str, require_pmc_state: bool = True) -> Dict[str, Any]:
    """Verify JWT signature, expiry, Redis/memory session, and per-jti PMC storage_state."""
    if not token or not isinstance(token, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token.",
        )

    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or corrupted authentication token.",
        )

    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64))
        payload = json.loads(_b64url_decode(payload_b64))
        provided_sig = _b64url_decode(sig_b64)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Corrupted authentication token.",
        )

    if header.get("alg") != JWT_ALGORITHM:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unsupported token algorithm.",
        )

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(_JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token signature.",
        )

    exp = payload.get("exp")
    jti = payload.get("jti")
    if not isinstance(exp, (int, float)) or exp <= time.time():
        if jti:
            revoke_session(jti=jti)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        )

    if not jti or _get_session(jti) is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer active. Please sign in again.",
        )

    if require_pmc_state and get_pmc_storage_state(jti) is None:
        revoke_session(jti=jti)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="PMC portal session not found. Please sign in again.",
        )

    return payload


def revoke_session(jti: Optional[str] = None, clear_all: bool = False) -> None:
    """Revoke a specific jti session + its PMC storage_state, or clear all local sessions."""
    if clear_all:
        if _redis_client is not None:
            try:
                for pattern in ("sarathi:session:*", "sarathi:pmc_state:*"):
                    keys = list(_redis_client.scan_iter(match=pattern))
                    if keys:
                        _redis_client.delete(*keys)
            except Exception as exc:
                logger.warning("Redis clear_all failed: %s", exc)
        _MEM_SESSIONS.clear()
        _MEM_PMC_STATES.clear()
        return

    if jti:
        if _redis_client is not None:
            try:
                _redis_client.delete(_session_key(jti), _pmc_state_key(jti))
            except Exception as exc:
                logger.warning("Redis delete session failed: %s", exc)
        _MEM_SESSIONS.pop(jti, None)
        _MEM_PMC_STATES.pop(jti, None)


def check_rate_limit(key: str, limit: int, window_seconds: int = 60) -> Tuple[bool, int]:
    """Fixed-window rate limiter backed by Redis (or in-memory fallback). Returns (allowed, remaining)."""
    now = int(time.time())
    bucket = now // window_seconds
    rl_key = f"sarathi:rl:{key}:{bucket}"

    if _redis_client is not None:
        try:
            count = _redis_client.incr(rl_key)
            if count == 1:
                _redis_client.expire(rl_key, window_seconds)
            return count <= limit, max(0, limit - count)
        except Exception as exc:
            logger.warning("Redis rate-limit check failed (%s); falling back to memory.", exc)

    timestamps = [ts for ts in _MEM_RATE_LIMITS.get(key, []) if now - ts < window_seconds]
    if len(timestamps) >= limit:
        _MEM_RATE_LIMITS[key] = timestamps
        return False, 0
    timestamps.append(now)
    _MEM_RATE_LIMITS[key] = timestamps
    return True, max(0, limit - len(timestamps))


def check_tpm_limit(key: str, tokens: int, limit: int, window_seconds: int = 60) -> Tuple[bool, int]:
    """Per-caller Tokens-Per-Minute (TPM) limiter backed by Redis or in-memory bucket."""
    tokens = max(1, int(tokens))
    bucket = int(time.time()) // window_seconds
    tpm_key = f"sarathi:tpm:{key}:{bucket}"

    if _redis_client is not None:
        try:
            cur = int(_redis_client.get(tpm_key) or 0)
            if cur + tokens > limit:
                return False, max(0, limit - cur)
            pipe = _redis_client.pipeline()
            pipe.incrby(tpm_key, tokens)
            pipe.expire(tpm_key, window_seconds + 10)
            pipe.execute()
            return True, max(0, limit - (cur + tokens))
        except Exception as exc:
            logger.warning("Redis TPM limit check failed (%s); falling back to memory.", exc)

    cur = _MEM_GEMINI_QUOTA.get(tpm_key, 0)
    if cur + tokens > limit:
        return False, max(0, limit - cur)
    _MEM_GEMINI_QUOTA[tpm_key] = cur + tokens
    return True, max(0, limit - (cur + tokens))


_MEM_GEMINI_QUOTA: Dict[str, int] = {}


def acquire_gemini_quota(
    rpm_limit: int = 14,
    rpd_limit: int = 480,
    tpm_limit: int = 240000,
    estimated_tokens: int = 350,
) -> bool:
    """
    Global outbound Gemini quota guard (matching Gemini 3.5 Flash Lite: 15 RPM / 500 RPD / 250K TPM).
    Returns True if within safe budget, False to trigger deterministic fallback without hitting 429.
    """
    now = int(time.time())
    min_bucket = now // 60
    day_bucket = now // 86400

    rpm_key = f"sarathi:gemini:rpm:{min_bucket}"
    rpd_key = f"sarathi:gemini:rpd:{day_bucket}"
    tpm_key = f"sarathi:gemini:tpm:{min_bucket}"

    if _redis_client is not None:
        try:
            cur_rpm = int(_redis_client.get(rpm_key) or 0)
            cur_rpd = int(_redis_client.get(rpd_key) or 0)
            cur_tpm = int(_redis_client.get(tpm_key) or 0)
            if cur_rpm >= rpm_limit or cur_rpd >= rpd_limit or (cur_tpm + estimated_tokens) > tpm_limit:
                return False
            pipe = _redis_client.pipeline()
            pipe.incr(rpm_key)
            pipe.expire(rpm_key, 70)
            pipe.incr(rpd_key)
            pipe.expire(rpd_key, 86500)
            pipe.execute()
            return True
        except Exception as exc:
            logger.warning("Redis Gemini quota check failed (%s); falling back to memory.", exc)

    cur_rpm = _MEM_GEMINI_QUOTA.get(rpm_key, 0)
    cur_rpd = _MEM_GEMINI_QUOTA.get(rpd_key, 0)
    cur_tpm = _MEM_GEMINI_QUOTA.get(tpm_key, 0)
    if cur_rpm >= rpm_limit or cur_rpd >= rpd_limit or (cur_tpm + estimated_tokens) > tpm_limit:
        return False
    _MEM_GEMINI_QUOTA[rpm_key] = cur_rpm + 1
    _MEM_GEMINI_QUOTA[rpd_key] = cur_rpd + 1
    return True


def record_gemini_tokens(total_tokens: int) -> None:
    """Record actual token usage from Gemini response.usage_metadata into the current minute TPM bucket."""
    if not total_tokens or total_tokens <= 0:
        return
    min_bucket = int(time.time()) // 60
    tpm_key = f"sarathi:gemini:tpm:{min_bucket}"
    if _redis_client is not None:
        try:
            pipe = _redis_client.pipeline()
            pipe.incrby(tpm_key, int(total_tokens))
            pipe.expire(tpm_key, 70)
            pipe.execute()
            return
        except Exception:
            pass
    _MEM_GEMINI_QUOTA[tpm_key] = _MEM_GEMINI_QUOTA.get(tpm_key, 0) + int(total_tokens)


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[Dict[str, Any]]:
    """Return authenticated user dict if a valid Bearer JWT is supplied, else None."""
    if not credentials or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = decode_and_verify_token(credentials.credentials, require_pmc_state=False)
        return {
            "mobile": payload.get("sub", ""),
            "name": payload.get("name", "Citizen"),
            "jti": payload.get("jti", ""),
            "exp": payload.get("exp", 0),
        }
    except HTTPException:
        return None


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Dict[str, Any]:
    """FastAPI dependency that enforces a valid Bearer JWT and active jti-keyed session."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )

    payload = decode_and_verify_token(credentials.credentials, require_pmc_state=True)
    return {
        "mobile": payload.get("sub", ""),
        "name": payload.get("name", "Citizen"),
        "jti": payload.get("jti", ""),
        "exp": payload.get("exp", 0),
    }
