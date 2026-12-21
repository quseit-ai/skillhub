import os
import secrets
from hashlib import sha256
from sqlite3 import IntegrityError, Row
from typing import Annotated, Literal

from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field

from .db import DB, passwords

router = APIRouter()
COOKIE = "skillhub_session"
TTL = 7 * 86400


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


class NewMember(Credentials):
    role: Literal["reviewer", "member"]


class MemberUpdate(BaseModel):
    role: Literal["reviewer", "member"]
    active: bool


class ChangePassword(BaseModel):
    current: str = Field(max_length=128)
    password: str = Field(min_length=12, max_length=128)


def digest(request: Request):
    return sha256(request.cookies.get(COOKIE, "").encode()).hexdigest()


def require_user(request: Request, db: DB):
    row = db.execute(
        """SELECT u.id, email, role FROM sessions s JOIN users u ON u.id=s.user_id
                        WHERE digest=? AND expires>unixepoch() AND active=1""",
        (digest(request),),
    ).fetchone()
    if not row:
        raise HTTPException(401, "请先登录")
    return row


User = Annotated[Row, Depends(require_user)]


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


def check_password(encoded: str, password: str):
    try:
        passwords.verify(encoded, password)
    except VerifyMismatchError:
        raise HTTPException(401, "邮箱或密码错误") from None


@router.post("/auth/login")
def login(body: Credentials, db: DB, response: Response):
    row = db.execute(
        "SELECT * FROM users WHERE email=? AND active=1", (body.email.lower(),)
    ).fetchone()
    if not row:
        raise HTTPException(401, "邮箱或密码错误")
    check_password(row["password_hash"], body.password)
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
    return [dict(row) for row in db.execute("SELECT id,email,role,active FROM users ORDER BY id")]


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
def update_member(member_id: int, body: MemberUpdate, db: DB, user: Admin):
    if not db.execute(
        "UPDATE users SET role=?, active=? WHERE id=? AND role!='admin'",
        (body.role, body.active, member_id),
    ).rowcount:
        raise HTTPException(404, "未找到可编辑的成员")
    if not body.active:
        db.execute("DELETE FROM sessions WHERE user_id=?", (member_id,))
