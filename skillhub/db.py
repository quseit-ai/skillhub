"""One SQLite file per installation, including immutable package bytes."""

import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Annotated
from zipfile import ZipFile

from argon2 import PasswordHasher
from fastapi import Depends
from pydantic import EmailStr, TypeAdapter

from .packages import file_manifest

passwords = PasswordHasher()
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','reviewer','member')),
    active INTEGER NOT NULL DEFAULT 1,
    approved INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS skills (
    slug TEXT PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL REFERENCES skills(slug),
    version TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    author_id INTEGER NOT NULL REFERENCES users(id),
    state TEXT NOT NULL CHECK(state IN ('pending','published','rejected','archived','withdrawn')),
    reviewer_id INTEGER REFERENCES users(id),
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    skill_md TEXT NOT NULL,
    files TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    package BLOB NOT NULL,
    kind TEXT NOT NULL DEFAULT 'SKILL',
    plugin_type TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS live_version ON versions(slug)
    WHERE state = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS pending_version ON versions(slug)
    WHERE state = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS version_number ON versions(slug,version)
    WHERE state != 'rejected';
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def connect():
    directory = Path(os.getenv("DATA_DIR", "data"))
    directory.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(directory / "skillhub.sqlite3", check_same_thread=False, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize():
    with closing(connect()) as db, db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript(SCHEMA)
        if db.execute("PRAGMA user_version").fetchone()[0] == 0:
            # Older manifests omitted desktop metadata. Read only the ZIP directory.
            for (version_id,) in db.execute("SELECT id FROM versions").fetchall():
                with db.blobopen("versions", "package", version_id, readonly=True) as blob:
                    with ZipFile(blob) as archive:
                        files = file_manifest(archive)
                db.execute(
                    "UPDATE versions SET files=? WHERE id=? AND files!=?",
                    (files, version_id, files),
                )
            db.execute("PRAGMA user_version = 1")
        if "approved" not in {
            row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()
        }:
            db.execute("ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 1")
        db.execute("PRAGMA user_version = 2")
        columns = {row["name"] for row in db.execute("PRAGMA table_info(versions)").fetchall()}
        if "kind" not in columns:
            db.execute("ALTER TABLE versions ADD COLUMN kind TEXT NOT NULL DEFAULT 'SKILL'")
        if "plugin_type" not in columns:
            db.execute("ALTER TABLE versions ADD COLUMN plugin_type TEXT")
        db.execute("PRAGMA user_version = 3")
        if not db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            email = TypeAdapter(EmailStr).validate_python(
                os.getenv("ADMIN_EMAIL", "admin@example.com")
            )
            password = os.getenv("ADMIN_PASSWORD", "")
            if not 12 <= len(password) <= 128:
                raise RuntimeError("Set ADMIN_PASSWORD to 12–128 characters for first startup.")
            db.execute(
                "INSERT INTO users(email,password_hash,role) VALUES (?,?,'admin')",
                (email.lower(), passwords.hash(password)),
            )


def connection():
    with closing(connect()) as db, db:
        yield db


DB = Annotated[sqlite3.Connection, Depends(connection, scope="function")]
