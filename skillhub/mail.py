"""Outbound email delivery and persisted SMTP settings."""

import json
import logging
import os
import re
import smtplib
import ssl
from email.message import EmailMessage

_log = logging.getLogger(__name__)
SETTINGS_KEY = "smtp"
TIMEOUT = 20
DEFAULTS = {
    "enabled": False,
    "host": "",
    "port": 465,
    "encryption": "ssl",
    "username": "",
    "password": "",
    "sender": "",
    "notify_email": "",
}
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]+")


def product_name():
    return os.getenv("HUB_NAME", "SkillHub")


def header_safe(value: str):
    return _CONTROL_RE.sub(" ", value).strip()


def load_config(db) -> dict:
    row = db.execute("SELECT value FROM settings WHERE key=?", (SETTINGS_KEY,)).fetchone()
    stored = json.loads(row["value"]) if row else {}
    return {**DEFAULTS, **stored}


def save_config(db, config: dict):
    db.execute(
        "INSERT INTO settings(key,value) VALUES(?,?) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (SETTINGS_KEY, json.dumps(config)),
    )


def available(config: dict) -> bool:
    return bool(
        config.get("enabled")
        and config.get("host")
        and config.get("port")
        and config.get("username")
        and config.get("password")
        and (config.get("sender") or config.get("username"))
    )


def sender_address(config: dict) -> str:
    return config.get("sender") or config.get("username") or ""


def _message(config: dict, to: str, subject: str, body: str) -> EmailMessage:
    message = EmailMessage()
    message["Subject"] = header_safe(subject)
    message["From"] = sender_address(config)
    message["To"] = to
    message.set_content(body)
    return message


def _deliver(config: dict, message: EmailMessage):
    host = config["host"]
    port = int(config["port"])
    username = config["username"]
    password = config["password"]
    encryption = config.get("encryption", "ssl")
    if encryption == "ssl":
        client = smtplib.SMTP_SSL(
            host, port, timeout=TIMEOUT, context=ssl.create_default_context()
        )
    else:
        client = smtplib.SMTP(host, port, timeout=TIMEOUT)
        if encryption == "starttls":
            client.ehlo()
            client.starttls(context=ssl.create_default_context())
            client.ehlo()
    with client:
        client.login(username, password)
        client.send_message(message)


def _error_label(exc: Exception) -> str:
    code = getattr(exc, "smtp_code", None)
    return f"{type(exc).__name__}（{code}）" if code else type(exc).__name__


def send_email(config: dict, to: str, subject: str, body: str) -> bool:
    if not available(config) or not to:
        return False
    try:
        _deliver(config, _message(config, to, subject, body))
    except Exception as exc:
        _log.warning("邮件发送失败 err=%s", _error_label(exc))
        return False
    return True


def send_test_email(config: dict, to: str) -> str | None:
    """Send a test message. Returns None on success, otherwise a short error label."""
    if not available(config):
        return "邮件服务未启用或配置不完整"
    try:
        _deliver(
            config,
            _message(
                config,
                to,
                f"{product_name()} 邮件服务测试",
                f"你好，\n\n这是一封来自 {product_name()} 的测试邮件，说明邮件服务配置可用。\n\n"
                f"—— {product_name()} 团队（本邮件由系统自动发出，请勿直接回复）\n",
            ),
        )
    except Exception as exc:
        _log.warning("测试邮件发送失败 err=%s", _error_label(exc))
        return _error_label(exc)
    return None
