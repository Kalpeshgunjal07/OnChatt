import os
import re
import secrets
import smtplib
import hmac
import hashlib
from email.message import EmailMessage
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Header, WebSocket
from dotenv import load_dotenv
from pathlib import Path

from db import connect_db


BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")

_DEV_SECRET = "onchatt-development-secret-change-me"
_APP_ENV = os.environ.get("ONCHATT_ENV", "development").strip().lower()
JWT_SECRET = os.environ.get("ONCHATT_JWT_SECRET", _DEV_SECRET).strip() or _DEV_SECRET
if _APP_ENV == "production" and JWT_SECRET == _DEV_SECRET:
    raise RuntimeError("ONCHATT_JWT_SECRET must be set to a strong secret when ONCHATT_ENV=production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.environ.get("ONCHATT_JWT_EXPIRE_MINUTES", "10080"))
OTP_SECRET = JWT_SECRET


def otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(code: str) -> str:
    return hmac.new(
        OTP_SECRET.encode("utf-8"),
        code.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def send_email_otp(email: str, code: str) -> None:
    smtp_host = os.environ.get("ONCHATT_SMTP_HOST", "").strip()
    smtp_user = os.environ.get("ONCHATT_SMTP_USER", "").strip()
    smtp_password = os.environ.get("ONCHATT_SMTP_PASSWORD", "").replace(" ", "").strip()
    if not smtp_host:
        if os.environ.get("ONCHATT_TESTING") == "1":
            return
        raise HTTPException(
            status_code=503,
            detail="Email verification is temporarily unavailable",
        )

    smtp_port = int(os.environ.get("ONCHATT_SMTP_PORT", "587"))
    from_email = os.environ.get("ONCHATT_SMTP_FROM", smtp_user)
    message = EmailMessage()
    message["Subject"] = "Your OnChatt verification code"
    message["From"] = from_email
    message["To"] = email
    message.set_content(
        f"Your OnChatt login code is {code}\n\n"
        "This code expires in 10 minutes. Do not share it with anyone."
    )

    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as smtp:
            smtp.ehlo()
            if smtp_port != 1025 and smtp_user and smtp_password:
                smtp.starttls()
                smtp.ehlo()
                smtp.login(smtp_user, smtp_password)
            smtp.send_message(message)
    except smtplib.SMTPAuthenticationError as exc:
        raise HTTPException(
            status_code=502,
            detail="Gmail authentication failed. Verify the app password and 2-Step Verification.",
        ) from exc
    except (smtplib.SMTPServerDisconnected, smtplib.SMTPException, OSError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Email server could not be reached. Check the SMTP configuration.",
        ) from exc


def normalize_phone(phone: str) -> str:
    cleaned = re.sub(r"[^\d+]", "", phone or "")
    if cleaned.startswith("+"):
        digits = cleaned[1:]
        return "+" + digits
    digits = cleaned
    if len(digits) == 10:
        return "+91" + digits
    return "+" + digits


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user_id: str, phone: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "phone": phone,
        "iat": now,
        "exp": now + timedelta(minutes=JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired session") from exc




def bearer_token(authorization: Optional[str] = Header(default=None)) -> Optional[str]:
    if not authorization:
        return None
    scheme, separator, token = authorization.partition(" ")
    if separator and scheme.lower() == "bearer" and token.strip():
        return token.strip()
    return None


def get_current_user(token: Optional[str] = Depends(bearer_token)) -> Optional[dict]:
    if token is None:
        return None
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid session")

    with connect_db() as db:
        account = db.execute(
            "SELECT user_id, phone, email, mobile_verified FROM auth_accounts WHERE user_id=?",
            (user_id,),
        ).fetchone()
        user = db.execute(
            "SELECT id,name,handle,status,color,avatar,bio,followers_count,role,verified,specialty,avatar_url,banner_url "
            "FROM users WHERE id=?",
            (user_id,),
        ).fetchone()
    if not account or not user:
        raise HTTPException(status_code=401, detail="Account no longer exists")
    return {
        "id": user_id,
        "phone": account["phone"],
        "email": account["email"],
        "mobile_verified": bool(account["mobile_verified"]),
        "user": dict(user),
    }


def require_user(current_user: Optional[dict] = Depends(get_current_user)) -> dict:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return current_user


def websocket_user(websocket: WebSocket, token: Optional[str]) -> str:
    if token:
        payload = decode_access_token(token)
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid session")
        return user_id
    return websocket.path_params["user_id"]
