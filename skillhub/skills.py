import json
import os
from sqlite3 import IntegrityError
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Request, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .accounts import Admin, Reviewer, User
from .db import DB
from .packages import CATEGORIES, MAX_BYTES, validate_package

router = APIRouter()
SUMMARY = """v.id,v.slug,v.name,v.description,v.category,v.version,v.state,
    strftime('%Y-%m-%dT%H:%M:%SZ',v.updated_at) updated_at,u.email author,v.author_id"""
SOURCE = " FROM versions v JOIN users u ON v.author_id=u.id "


@router.get("/hub/public")
def public_hub(db: DB):
    rows = db.execute("""SELECT slug,name,description,category,version,
        strftime('%Y-%m-%dT%H:%M:%SZ',updated_at) updated_at
        FROM versions WHERE state='published' ORDER BY updated_at DESC,id DESC""")
    return {
        "name": os.getenv("HUB_NAME", "SkillHub"),
        "categories": [{"key": k} for k in CATEGORIES],
        "items": [dict(row) for row in rows],
    }


@router.get("/skills/library")
def library(db: DB, user: User):
    return [
        dict(row)
        for row in db.execute(
            f"SELECT {SUMMARY} {SOURCE} WHERE v.state='published' ORDER BY v.updated_at DESC,v.id DESC"
        )
    ]


@router.get("/skills/mine")
def mine(db: DB, user: User):
    return [
        dict(row)
        for row in db.execute(
            f"SELECT {SUMMARY}, v.note {SOURCE} WHERE v.author_id=? ORDER BY v.id DESC",
            (user["id"],),
        )
    ]


@router.get("/skills/review")
def queue(db: DB, user: Reviewer):
    return [
        dict(row)
        for row in db.execute(f"SELECT {SUMMARY} {SOURCE} WHERE v.state='pending' ORDER BY v.id")
    ]


@router.post("/skills/{slug}/versions", status_code=201)
async def submit(
    slug: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")],
    request: Request,
    db: DB,
    user: User,
    category: str = "",
):
    if category and category not in CATEGORIES:
        raise HTTPException(422, "未知分类")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "ZIP 超过 50 MiB")
        data.extend(chunk)
    package = await run_in_threadpool(validate_package, data)
    if category:
        package["category"] = category

    def save():
        db.execute("INSERT OR IGNORE INTO skills VALUES(?,?)", (slug, user["id"]))
        owner = db.execute("SELECT owner_id FROM skills WHERE slug=?", (slug,)).fetchone()[0]
        if owner != user["id"] and user["role"] != "admin":
            raise HTTPException(403, "此标识已被占用，仅原作者或管理员可更新")
        try:
            row = db.execute(
                """INSERT INTO versions(slug,version,name,description,category,author_id,state,skill_md,files,sha256,package)
                VALUES(:slug,:version,:name,:description,:category,:author_id,'pending',:skill_md,:files,:sha256,:package)""",
                dict(package, slug=slug, author_id=user["id"], package=data),
            )
        except IntegrityError:
            raise HTTPException(409, "已有版本待审或版本号重复") from None
        return {"id": row.lastrowid}

    return await run_in_threadpool(save)


def accessible(db, user, version_id, columns):
    row = db.execute(f"SELECT {SUMMARY}, {columns} {SOURCE} WHERE v.id=?", (version_id,)).fetchone()
    if not row or (
        row["state"] not in ("published", "archived")
        and user["role"] == "member"
        and row["author_id"] != user["id"]
    ):
        raise HTTPException(404, "版本不存在或无权查看")
    return row


@router.get("/versions/{version_id}")
def detail(version_id: int, db: DB, user: User):
    row = accessible(db, user, version_id, "v.skill_md,v.sha256,v.files")
    history = db.execute(
        "SELECT id,version FROM versions WHERE slug=? AND state IN ('published','archived') ORDER BY id DESC",
        (row["slug"],),
    )
    return {**row, "files": json.loads(row["files"]), "history": [dict(r) for r in history]}


@router.get("/versions/{version_id}/download")
def download(version_id: int, db: DB, user: User):
    row = accessible(db, user, version_id, "v.package")
    filename = f"{row['slug']}-{row['version']}.zip"
    return Response(
        row["package"],
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


class Decision(BaseModel):
    action: Literal["approve", "reject"]
    note: str = Field(default="", max_length=1000)


@router.post("/versions/{version_id}/review")
def review(version_id: int, decision: Decision, db: DB, user: Reviewer):
    db.execute("BEGIN IMMEDIATE")
    row = db.execute(
        "SELECT slug,author_id FROM versions WHERE id=? AND state='pending'", (version_id,)
    ).fetchone()
    if not row:
        raise HTTPException(409, "版本已处理或不存在")
    if row["author_id"] == user["id"]:
        raise HTTPException(403, "不能审核自己的提交")
    if decision.action == "approve":
        # Keep the previous release live until the replacement is approved.
        db.execute(
            "UPDATE versions SET state='archived' WHERE slug=? AND state='published'",
            (row["slug"],),
        )
        state = "published"
    else:
        if not decision.note.strip():
            raise HTTPException(422, "请填写驳回原因")
        state = "rejected"
    db.execute(
        "UPDATE versions SET state=?,note=?,reviewer_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (state, decision.note.strip(), user["id"], version_id),
    )


@router.post("/skills/{slug}/withdraw")
def withdraw(slug: str, db: DB, user: Admin):
    if not db.execute(
        "UPDATE versions SET state='withdrawn' WHERE slug=? AND state IN ('published','archived')",
        (slug,),
    ).rowcount:
        raise HTTPException(404, "技能尚未发布")
