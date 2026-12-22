import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any, Dict

# Prefer JWT_SECRET in production Docker deployments, with dev fallback.
SECRET_KEY = (
    os.environ.get("JWT_SECRET")
    or os.environ.get("GATEFLOW_TOKEN_SECRET")
    or "gateflow-stage1-mvp-hmac-secret-2026"
)
DEFAULT_TOKEN_TTL_SECONDS = int(os.environ.get("GATEFLOW_TOKEN_TTL_SECONDS", 24 * 3600))


class TokenError(Exception):
    """Raised when an approval token is malformed, tampered with, or expired."""


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_approval_token(
    payload: Dict[str, Any], ttl_seconds: int = DEFAULT_TOKEN_TTL_SECONDS
) -> str:
    """Create a compact HMAC-SHA256 signed, expiring single-use JWT-format token."""
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    claims = {
        **payload,
        "jti": secrets.token_hex(12),
        "iat": now,
        "exp": now + ttl_seconds,
    }
    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    claims_b64 = _b64url_encode(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{claims_b64}".encode("ascii")
    sig = hmac.new(SECRET_KEY.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header_b64}.{claims_b64}.{_b64url_encode(sig)}"


def verify_approval_token(token: str) -> Dict[str, Any]:
    """Verify HMAC-SHA256 signature and expiration timestamp."""
    parts = token.split(".")
    if len(parts) != 3:
        raise TokenError("Malformed approval token.")

    header_b64, claims_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{claims_b64}".encode("ascii")
    expected_sig = hmac.new(
        SECRET_KEY.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()

    try:
        provided_sig = _b64url_decode(sig_b64)
    except Exception as exc:
        raise TokenError("Invalid base64 encoding in token signature.") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise TokenError("Invalid approval token signature.")

    try:
        claims = json.loads(_b64url_decode(claims_b64).decode("utf-8"))
    except Exception as exc:
        raise TokenError("Unable to decode approval token payload.") from exc

    exp = claims.get("exp")
    if not isinstance(exp, int) or int(time.time()) > exp:
        raise TokenError("Approval token has expired.")

    return claims
