import os
import re
import secrets
import threading
import time
from collections import deque
from hashlib import sha256
from sqlite3 import IntegrityError, Row
from typing import Annotated, Literal

from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field

from . import mail
from .db import DB, passwords

router = APIRouter()
COOKIE = "skillhub_session"
TTL = 7 * 86400
LOGIN_WINDOW = 10 * 60
LOGIN_MAX_ACCOUNT_ATTEMPTS = 5
LOGIN_MAX_IP_ATTEMPTS = 50
_login_failures: dict[str, deque[float]] = {}
_login_lock = threading.Lock()
_DUMMY_HASH = passwords.hash("skillhub-dummy-password")


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


class NewMember(Credentials):
    password: str = Field(min_length=12, max_length=128)
    role: Literal["reviewer", "member"]


class MemberUpdate(BaseModel):
    role: Literal["reviewer", "member"]
    active: bool
    approved: bool | None = None


class ChangePassword(BaseModel):
    current: str = Field(max_length=128)
    password: str = Field(min_length=12, max_length=128)


def digest(request: Request):
    return sha256(request.cookies.get(COOKIE, "").encode()).hexdigest()


def _session_user(request: Request, db):
    return db.execute(
        """SELECT u.id, email, role FROM sessions s JOIN users u ON u.id=s.user_id
                        WHERE digest=? AND expires>unixepoch() AND active=1 AND approved=1""",
        (digest(request),),
    ).fetchone()


def require_user(request: Request, db: DB):
    row = _session_user(request, db)
    if not row:
        raise HTTPException(401, "请先登录")
    return row


def optional_user(request: Request, db: DB):
    return _session_user(request, db)


User = Annotated[Row, Depends(require_user)]
OptionalUser = Annotated[Row | None, Depends(optional_user)]


def require_admin(user: User):
    if user["role"] != "admin":
        raise HTTPException(403, "仅管理员可操作")
    return user


Admin = Annotated[Row, Depends(require_admin)]


def require_reviewer(user: User):
    if user["role"] == "member":
        raise HTTPException(403, "无审核权限")
    return user


Reviewer = Annotated[Row, Depends(require_reviewer)]


def _login_keys(request: Request, email: str):
    ip = request.client.host if request.client else "unknown"
    return (
        (f"account:{ip}|{email}", LOGIN_MAX_ACCOUNT_ATTEMPTS),
        (f"ip:{ip}", LOGIN_MAX_IP_ATTEMPTS),
    )


def _recent_failures(key: str, now: float):
    bucket = _login_failures.get(key)
    if not bucket:
        return 0
    cutoff = now - LOGIN_WINDOW
    while bucket and bucket[0] <= cutoff:
        bucket.popleft()
    if not bucket:
        _login_failures.pop(key, None)
    return len(bucket)


def check_login_throttle(request: Request, email: str):
    now = time.monotonic()
    with _login_lock:
        for key, limit in _login_keys(request, email):
            if _recent_failures(key, now) >= limit:
                retry_after = max(1, int(_login_failures[key][0] + LOGIN_WINDOW - now))
                raise HTTPException(
                    429,
                    "登录尝试过于频繁，请稍后再试",
                    headers={"Retry-After": str(retry_after)},
                )


def record_login_failure(request: Request, email: str):
    now = time.monotonic()
    with _login_lock:
        for key, _ in _login_keys(request, email):
            _recent_failures(key, now)
            _login_failures.setdefault(key, deque()).append(now)


def clear_login_failures(request: Request, email: str):
    with _login_lock:
        for key, _ in _login_keys(request, email):
            _login_failures.pop(key, None)


def check_password(encoded: str, password: str):
    try:
        passwords.verify(encoded, password)
    except VerifyMismatchError:
        raise HTTPException(401, "邮箱或密码错误") from None


def validate_password_policy(password: str):
    problems = [
        name
        for name, pattern in (
            ("小写字母", r"[a-z]"),
            ("大写字母", r"[A-Z]"),
            ("数字", r"\d"),
            ("符号", r"[^A-Za-z0-9]"),
        )
        if not re.search(pattern, password)
    ]
    if len(password) < 10 or problems:
        raise HTTPException(422, "密码不满足策略：≥10 位且包含大小写字母、数字与符号")


def _schedule_mail(
    background_tasks: BackgroundTasks, config: dict, to: str, subject: str, body: str
):
    if mail.available(config) and to:
        background_tasks.add_task(mail.send_email, config, to, subject, body)


def _registration_mail(db, background_tasks: BackgroundTasks, to: str, subject: str, body: str):
    _schedule_mail(background_tasks, mail.load_config(db), to, subject, body)


def _email_enabled(db):
    return mail.available(mail.load_config(db))


@router.get("/auth/register-config")
def register_config(db: DB):
    return {"email_enabled": _email_enabled(db)}


@router.post("/auth/register", status_code=201)
def register(body: Credentials, db: DB, background_tasks: BackgroundTasks):
    validate_password_policy(body.password)
    email = body.email.lower()
    try:
        db.execute(
            "INSERT INTO users(email,password_hash,role,approved) VALUES(?,?,'member',0)",
            (email, passwords.hash(body.password)),
        )
    except IntegrityError:
        raise HTTPException(409, "邮箱已注册") from None
    config = mail.load_config(db)
    email_enabled = mail.available(config)
    if email_enabled:
        product = mail.product_name()
        _schedule_mail(
            background_tasks,
            config,
            email,
            f"{product} 注册申请已提交",
            f"你好，\n\n你已提交 {product} 的注册申请，当前正在等待管理员审批。\n"
            "审批通过后即可使用本邮箱和密码登录。\n\n"
            f"—— {product} 团队（本邮件由系统自动发出，请勿直接回复）\n",
        )
        rows = db.execute(
            "SELECT email FROM users WHERE role='admin' AND active=1 AND approved=1"
        ).fetchall()
        admin_emails = [
            item.strip() for item in config.get("notify_email", "").split(",") if item.strip()
        ] or [row["email"] for row in rows]
        for address in admin_emails:
            _schedule_mail(
                background_tasks,
                config,
                address,
                f"{product} 新的注册申请待审批",
                f"新的注册申请待审批。\n\n邮箱：{email}\n\n请进入控制台「成员管理」审批。\n",
            )
    return {"status": "pending", "email_notification": email_enabled}


@router.post("/auth/login")
def login(body: Credentials, request: Request, db: DB, response: Response):
    email = body.email.lower()
    check_login_throttle(request, email)
    row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    encoded = row["password_hash"] if row else _DUMMY_HASH
    try:
        passwords.verify(encoded, body.password)
    except VerifyMismatchError:
        record_login_failure(request, email)
        raise HTTPException(401, "邮箱或密码错误") from None
    if not row or not row["active"]:
        record_login_failure(request, email)
        raise HTTPException(401, "邮箱或密码错误")
    if not row["approved"]:
        raise HTTPException(403, "账号待管理员审核，批准后方可登录")
    clear_login_failures(request, email)
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=unixepoch()")
    db.execute(
        "INSERT INTO sessions VALUES(?,?,unixepoch()+?)",
        (sha256(token.encode()).hexdigest(), row["id"], TTL),
    )
    response.set_cookie(
        COOKIE,
        token,
        max_age=TTL,
        httponly=True,
        samesite="lax",
        secure=os.getenv("SECURE_COOKIE") == "1",
    )
    return {k: row[k] for k in ("id", "email", "role")}


@router.get("/auth/me")
def me(user: User):
    return dict(user)


@router.post("/auth/logout")
def logout(request: Request, db: DB, response: Response):
    db.execute("DELETE FROM sessions WHERE digest=?", (digest(request),))
    response.delete_cookie(COOKIE)


@router.post("/auth/password")
def change_password(body: ChangePassword, user: User, db: DB, response: Response):
    encoded = db.execute("SELECT password_hash FROM users WHERE id=?", (user["id"],)).fetchone()[0]
    check_password(encoded, body.current)
    db.execute(
        "UPDATE users SET password_hash=? WHERE id=?", (passwords.hash(body.password), user["id"])
    )
    db.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
    response.delete_cookie(COOKIE)


@router.get("/members")
def members(db: DB, user: Admin):
    return [
        dict(row)
        for row in db.execute("SELECT id,email,role,active,approved FROM users ORDER BY id")
    ]


@router.post("/members", status_code=201)
def add_member(body: NewMember, db: DB, user: Admin):
    try:
        db.execute(
            "INSERT INTO users(email,password_hash,role) VALUES(?,?,?)",
            (body.email.lower(), passwords.hash(body.password), body.role),
        )
    except IntegrityError:
        raise HTTPException(409, "邮箱已存在") from None


@router.patch("/members/{member_id}")
def update_member(
    member_id: int,
    body: MemberUpdate,
    db: DB,
    user: Admin,
    background_tasks: BackgroundTasks,
):
    target = db.execute(
        "SELECT email, approved FROM users WHERE id=? AND role!='admin'", (member_id,)
    ).fetchone()
    if not target:
        raise HTTPException(404, "未找到可编辑的成员")
    approved = None if body.approved is None else int(body.approved)
    db.execute(
        "UPDATE users SET role=?, active=?, approved=COALESCE(?, approved) WHERE id=?",
        (body.role, body.active, approved, member_id),
    )
    if not body.active or body.approved is False:
        db.execute("DELETE FROM sessions WHERE user_id=?", (member_id,))
    if target["approved"] == 0 and body.approved is True:
        product = mail.product_name()
        _registration_mail(
            db,
            background_tasks,
            target["email"],
            f"{product} 注册申请已通过",
            f"你好，\n\n你的 {product} 注册申请已通过管理员审批，"
            "现在可以使用本邮箱和密码登录。\n\n"
            f"—— {product} 团队（本邮件由系统自动发出，请勿直接回复）\n",
        )


@router.delete("/members/{member_id}")
def reject_member(member_id: int, db: DB, user: Admin, background_tasks: BackgroundTasks):
    target = db.execute(
        "SELECT email FROM users WHERE id=? AND approved=0 AND role!='admin'", (member_id,)
    ).fetchone()
    if not target:
        raise HTTPException(404, "未找到待审批的申请")
    db.execute("DELETE FROM users WHERE id=?", (member_id,))
    product = mail.product_name()
    _registration_mail(
        db,
        background_tasks,
        target["email"],
        f"{product} 注册申请未通过",
        f"你好，\n\n你的 {product} 注册申请未通过管理员审批。如有疑问请联系管理员。\n\n"
        f"—— {product} 团队（本邮件由系统自动发出，请勿直接回复）\n",
    )
    return {"id": member_id}
