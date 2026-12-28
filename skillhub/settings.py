import json
import re
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr, Field, TypeAdapter, ValidationError

from . import mail
from .accounts import Admin
from .db import DB

router = APIRouter()
HUB_VISIBILITY_KEY = "hub_visibility"
HUB_VISIBILITY_DEFAULTS = {"show_skills": True, "show_plugins": True}
DEFAULT_SKILL_CATEGORIES = [
    {"key": "legal", "label": "法务"},
    {"key": "finance", "label": "财务"},
    {"key": "education", "label": "教育"},
    {"key": "office", "label": "办公"},
    {"key": "general", "label": "通用"},
]
DEFAULT_PLUGIN_CATEGORIES = [
    {"key": "ui_enhancement", "label": "UI增强"},
    {"key": "connectors", "label": "连接器"},
    {"key": "sessions_messages", "label": "会话与消息"},
    {"key": "tools_capabilities", "label": "工具与能力"},
    {"key": "notifications_integrations", "label": "通知与集成"},
    {"key": "other", "label": "其他"},
]
DEFAULT_CATEGORIES = DEFAULT_SKILL_CATEGORIES
CATEGORY_KEY_RE = re.compile(r"^[a-z0-9_]{1,32}\Z")
LEGACY_PLUGIN_CATEGORY_KEYS = ["legal", "finance", "education", "office", "general"]


def _load_categories(value, default):
    if not isinstance(value, list):
        return [dict(item) for item in default]
    result = []
    for item in value:
        if not isinstance(item, dict):
            continue
        key = item.get("key")
        label = item.get("label", "")
        if isinstance(key, str) and key:
            result.append({"key": key, "label": label if isinstance(label, str) else ""})
    return result


def _plugin_categories(value):
    if isinstance(value, list):
        keys = [item.get("key") for item in value if isinstance(item, dict)]
        if keys == LEGACY_PLUGIN_CATEGORY_KEYS:
            return [dict(item) for item in DEFAULT_PLUGIN_CATEGORIES]
    return _load_categories(value, DEFAULT_PLUGIN_CATEGORIES)


def load_hub_visibility(db) -> dict:
    row = db.execute("SELECT value FROM settings WHERE key=?", (HUB_VISIBILITY_KEY,)).fetchone()
    stored = json.loads(row["value"]) if row else {}
    return {
        "show_skills": bool(stored.get("show_skills", HUB_VISIBILITY_DEFAULTS["show_skills"])),
        "show_plugins": bool(stored.get("show_plugins", HUB_VISIBILITY_DEFAULTS["show_plugins"])),
        "skill_categories": _load_categories(
            stored.get("skill_categories"), DEFAULT_SKILL_CATEGORIES
        ),
        "plugin_categories": _plugin_categories(stored.get("plugin_categories")),
    }


def save_hub_visibility(db, config: dict):
    db.execute(
        "INSERT INTO settings(key,value) VALUES(?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (HUB_VISIBILITY_KEY, json.dumps(config)),
    )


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


class CategoryItem(BaseModel):
    key: str = Field(min_length=1, max_length=32)
    label: str = Field(default="", max_length=64)


class HubVisibilityIn(BaseModel):
    show_skills: bool | None = None
    show_plugins: bool | None = None
    skill_categories: list[CategoryItem] | None = None
    plugin_categories: list[CategoryItem] | None = None


class HubVisibilityOut(BaseModel):
    show_skills: bool
    show_plugins: bool
    skill_categories: list[CategoryItem]
    plugin_categories: list[CategoryItem]


def _validate_categories(items: list[CategoryItem], label: str) -> list[dict]:
    if len(items) > 50:
        raise HTTPException(422, f"{label}最多支持 50 个")
    result = []
    seen = set()
    for item in items:
        key = item.key.strip()
        if not CATEGORY_KEY_RE.fullmatch(key):
            raise HTTPException(422, f"{label}标识仅支持小写字母、数字和下划线，最多 32 个字符")
        if key == "uncategorized":
            raise HTTPException(422, f"{label}标识不能使用 uncategorized")
        if key in seen:
            raise HTTPException(422, f"{label}标识不能重复")
        seen.add(key)
        name = item.label.strip()
        if len(name) > 64:
            raise HTTPException(422, f"{label}名称最多 64 个字符")
        result.append({"key": key, "label": name or key})
    return result


@router.get("/settings/hub")
def get_hub_visibility(db: DB, user: Admin):
    return HubVisibilityOut(**load_hub_visibility(db))


@router.put("/settings/hub")
def update_hub_visibility(body: HubVisibilityIn, db: DB, user: Admin):
    current = load_hub_visibility(db)
    config = {
        "show_skills": (
            body.show_skills if body.show_skills is not None else current["show_skills"]
        ),
        "show_plugins": (
            body.show_plugins if body.show_plugins is not None else current["show_plugins"]
        ),
        "skill_categories": (
            _validate_categories(body.skill_categories, "技能类别")
            if body.skill_categories is not None
            else current["skill_categories"]
        ),
        "plugin_categories": (
            _validate_categories(body.plugin_categories, "插件类别")
            if body.plugin_categories is not None
            else current["plugin_categories"]
        ),
    }
    save_hub_visibility(db, config)
    return get_hub_visibility(db, user)
