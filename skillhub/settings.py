from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field, TypeAdapter, ValidationError

from . import mail
from .accounts import Admin
from .db import DB

router = APIRouter()


class EmailSettingsIn(BaseModel):
    enabled: bool = False
    host: str = Field(default="", max_length=255)
    port: int = Field(default=465, ge=1, le=65535)
    encryption: Literal["ssl", "starttls", "none"] = "ssl"
    username: str = Field(default="", max_length=255)
    password: str | None = Field(default=None, max_length=512)
    sender: str = Field(default="", max_length=255)
    notify_email: str = Field(default="", max_length=1000)


class EmailSettingsOut(BaseModel):
    enabled: bool
    host: str
    port: int
    encryption: Literal["ssl", "starttls", "none"]
    username: str
    password_set: bool
    sender: str
    notify_email: str


def _email(value: str, message: str) -> str:
    try:
        return str(TypeAdapter(EmailStr).validate_python(value))
    except ValidationError:
        raise HTTPException(422, message) from None


@router.get("/settings/email")
def get_email_settings(db: DB, user: Admin):
    config = mail.load_config(db)
    return EmailSettingsOut(
        enabled=bool(config["enabled"]),
        host=config["host"],
        port=int(config["port"]),
        encryption=config["encryption"],
        username=config["username"],
        password_set=bool(config["password"]),
        sender=config["sender"],
        notify_email=config["notify_email"],
    )


@router.put("/settings/email")
def update_email_settings(body: EmailSettingsIn, db: DB, user: Admin):
    config = mail.load_config(db)
    password = body.password or ""
    if password.strip() == "":
        password = config["password"]
    host = body.host.strip()
    username = body.username.strip()
    sender = body.sender.strip()
    notify = body.notify_email.strip()
    if sender:
        sender = _email(sender, "发件人邮箱格式不正确")
    if notify:
        for address in notify.split(","):
            if address.strip():
                _email(address.strip(), "通知邮箱格式不正确")
    if body.enabled:
        if not host or not username:
            raise HTTPException(422, "启用邮件服务前请填写 SMTP 服务器和用户名")
        if not password:
            raise HTTPException(422, "启用邮件服务前请填写 SMTP 密码")
        if not sender and not username:
            raise HTTPException(422, "请填写发件人邮箱")
    config = {
        "enabled": body.enabled,
        "host": host,
        "port": body.port,
        "encryption": body.encryption,
        "username": username,
        "password": password,
        "sender": sender,
        "notify_email": notify,
    }
    mail.save_config(db, config)
    return get_email_settings(db, user)


@router.post("/settings/email/test")
def test_email_settings(db: DB, user: Admin):
    config = mail.load_config(db)
    if not mail.available(config):
        raise HTTPException(422, "邮件服务未启用或配置不完整")
    error = mail.send_test_email(config, user["email"])
    if error:
        raise HTTPException(502, f"测试邮件发送失败：{error}")
    return {"sent": True}
