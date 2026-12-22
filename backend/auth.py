import hashlib
import hmac
import secrets
from typing import Callable, Optional

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import User
from security import TokenError, create_approval_token, verify_approval_token

AUTH_TOKEN_TTL_SECONDS = 24 * 3600

DEMO_USERS = [
    ("deo@plant.local", "gateflow123", "R. Sharma", "DEO", None, "PLT-01"),
    ("buyer@plant.local", "gateflow123", "S. Rao", "BUYER", "PG-02", "PLT-01"),
    ("k.mehta@plant.local", "gateflow123", "K. Mehta", "BUYER", "PG-01", "PLT-01"),
    ("d.nair@plant.local", "gateflow123", "D. Nair", "BUYER", "PG-03", "PLT-01"),
    ("p.joshi@plant.local", "gateflow123", "P. Joshi", "BUYER", "PG-04", "PLT-01"),
    ("m.verma@plant.local", "gateflow123", "M. Verma", "BUYER", "PG-05", "PLT-01"),
    ("mrpc@plant.local", "gateflow123", "A. Deshmukh", "MRPC", None, "PLT-01"),
    ("r.iyer@plant.local", "gateflow123", "R. Iyer", "MRPC", None, "PLT-01"),
    ("n.kapoor@plant.local", "gateflow123", "N. Kapoor", "MRPC", None, "PLT-01"),
    ("logistics@plant.local", "gateflow123", "V. Kulkarni", "LOGISTICS_MGR", None, "PLT-01"),
    ("schead@plant.local", "gateflow123", "S. Nair", "SC_HEAD", None, "PLT-01"),
    ("planthead@plant.local", "gateflow123", "M. Vasudevan", "PLANT_HEAD", None, "PLT-01"),
]

MRPC_TEAMS = [
    {
        "team_id": "MRPC-01",
        "name": "Powertrain MRP",
        "lead_name": "A. Deshmukh",
        "lead_email": "mrpc@plant.local",
        "purch_groups": ["PG-01", "PG-02"],
    },
    {
        "team_id": "MRPC-02",
        "name": "Chassis & Suspension MRP",
        "lead_name": "R. Iyer",
        "lead_email": "r.iyer@plant.local",
        "purch_groups": ["PG-03", "PG-04"],
    },
    {
        "team_id": "MRPC-03",
        "name": "Electrical & Trim MRP",
        "lead_name": "N. Kapoor",
        "lead_email": "n.kapoor@plant.local",
        "purch_groups": ["PG-05"],
    },
]

PG_TO_MRPC = {
    pg: team["team_id"]
    for team in MRPC_TEAMS
    for pg in team["purch_groups"]
}

_PG_TO_DB = {
    "PG-01": "PG1",
    "PG-02": "PG2",
    "PG-03": "PG3",
    "PG-04": "PG4",
    "PG-05": "PG5",
    "PG1": "PG1",
    "PG2": "PG2",
    "PG3": "PG3",
    "PG4": "PG4",
    "PG5": "PG5",
}

_PG_TO_DISPLAY = {
    "PG1": "PG-01",
    "PG2": "PG-02",
    "PG3": "PG-03",
    "PG4": "PG-04",
    "PG5": "PG-05",
    "PG-01": "PG-01",
    "PG-02": "PG-02",
    "PG-03": "PG-03",
    "PG-04": "PG-04",
    "PG-05": "PG-05",
}


def normalize_pg(pg: Optional[str]) -> Optional[str]:
    if not pg:
        return None
    return _PG_TO_DB.get(pg.strip().upper(), pg.strip().upper())


def display_pg(pg: Optional[str]) -> Optional[str]:
    if not pg:
        return None
    return _PG_TO_DISPLAY.get(pg.strip().upper(), pg.strip().upper())


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        120_000,
    ).hex()
    return f"{salt_hex}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, expected_digest = stored_hash.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        120_000,
    ).hex()
    return hmac.compare_digest(candidate, expected_digest)


def seed_users(db: Session) -> None:
    """Seed the 6 stakeholder roles + additional buyer purchasing groups."""
    for email, raw_pw, full_name, role, purch_group, plant_code in DEMO_USERS:
        existing = db.query(User).filter(User.email == email).first()
        if not existing:
            db.add(
                User(
                    email=email,
                    password_hash=hash_password(raw_pw),
                    full_name=full_name,
                    role=role,
                    purch_group=purch_group,
                    plant_code=plant_code,
                )
            )
    db.commit()


def user_to_dict(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "purch_group": user.purch_group,
        "purch_group_db": normalize_pg(user.purch_group),
        "plant_code": user.plant_code,
    }


def create_auth_token(user: User) -> str:
    return create_approval_token(
        {
            "typ": "access",
            "user_id": user.id,
            "email": user.email,
            "role": user.role,
            "purch_group": user.purch_group,
            "full_name": user.full_name,
            "plant_code": user.plant_code,
        },
        ttl_seconds=AUTH_TOKEN_TTL_SECONDS,
    )


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        claims = verify_approval_token(token)
    except TokenError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    if claims.get("typ") != "access":
        raise HTTPException(status_code=401, detail="Invalid access token type.")
    user = db.query(User).filter(User.id == claims.get("user_id")).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account no longer exists.")
    return user


def require_roles(*allowed_roles: str) -> Callable:
    def _dep(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Role '{user.role}' is not permitted to access this resource.",
            )
        return user

    return _dep
