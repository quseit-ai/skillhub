import json
import os
from sqlite3 import IntegrityError
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .accounts import Admin, OptionalUser, Reviewer, User
from .db import DB
from .packages import KINDS, MAX_BYTES, validate_package
from .settings import load_hub_visibility

router = APIRouter()
SUMMARY = """v.id,v.slug,v.name,v.description,v.category,v.version,v.state,
    v.kind,v.plugin_type,strftime('%Y-%m-%dT%H:%M:%SZ',v.updated_at) updated_at,
    u.email author,v.author_id"""
SOURCE = " FROM versions v JOIN users u ON v.author_id=u.id "


def filter_kinds(kind: str | None, kinds: str | None):
    raw = kinds if kinds not in (None, "") else kind
    if not raw:
        return None
    result = []
    for part in raw.split(","):
        value = part.strip().upper()
        if value not in KINDS:
            raise HTTPException(422, "类型筛选仅支持 SKILL 或 PLUGIN")
        if value not in result:
            result.append(value)
    return result


def kind_clause(kinds):
    if kinds is None:
        return "", ()
    if not kinds:
        return " AND 1=0", ()
    placeholders = ",".join("?" for _ in kinds)
    return f" AND v.kind IN ({placeholders})", tuple(kinds)


@router.get("/categories")
def categories(db: DB):
    visibility = load_hub_visibility(db)
    return {
        "skill_categories": visibility["skill_categories"],
        "plugin_categories": visibility["plugin_categories"],
    }


@router.get("/hub/public")
def public_hub(db: DB, kind: str | None = None, kinds: str | None = None):
    visibility = load_hub_visibility(db)
    allowed = []
    if visibility["show_skills"]:
        allowed.append("SKILL")
    if visibility["show_plugins"]:
        allowed.append("PLUGIN")
    requested = filter_kinds(kind, kinds)
    if requested is not None:
        allowed = [value for value in requested if value in allowed]
    clause, args = kind_clause(allowed)
    rows = db.execute(
        f"""SELECT v.slug,v.name,v.description,v.category,v.version,v.kind,v.plugin_type,
        strftime('%Y-%m-%dT%H:%M:%SZ',v.updated_at) updated_at
        FROM versions v WHERE v.state='published'{clause} ORDER BY v.updated_at DESC,v.id DESC""",
        args,
    )
    combined = []
    seen = set()
    for item in visibility["skill_categories"] + visibility["plugin_categories"]:
        if item["key"] not in seen:
            seen.add(item["key"])
            combined.append(item)
    return {
        "name": os.getenv("HUB_NAME", "SkillHub"),
        "categories": combined,
        "skill_categories": visibility["skill_categories"],
        "plugin_categories": visibility["plugin_categories"],
        "items": [dict(row) for row in rows],
        "show_skills": visibility["show_skills"],
        "show_plugins": visibility["show_plugins"],
    }


@router.get("/hub/public/{slug}")
def public_detail(slug: str, db: DB, user: OptionalUser):
    visibility = load_hub_visibility(db)
    row = db.execute(
        """SELECT v.slug,v.name,v.description,v.category,v.version,v.kind,v.plugin_type,
        strftime('%Y-%m-%dT%H:%M:%SZ',v.updated_at) updated_at,
        v.skill_md,v.files,v.sha256
        FROM versions v WHERE v.slug=? AND v.state='published'""",
        (slug,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "内容不存在或未公开展示")
    if row["kind"] == "SKILL" and not visibility["show_skills"]:
        raise HTTPException(404, "内容不存在或未公开展示")
    if row["kind"] == "PLUGIN" and not visibility["show_plugins"]:
        raise HTTPException(404, "内容不存在或未公开展示")
    summary = {
        "slug": row["slug"],
        "name": row["name"],
        "description": row["description"],
        "category": row["category"],
        "version": row["version"],
        "kind": row["kind"],
        "plugin_type": row["plugin_type"],
        "updated_at": row["updated_at"],
        "content_available": user is not None,
    }
    if user is None:
        return summary
    return {
        **summary,
        "skill_md": row["skill_md"],
        "files": json.loads(row["files"]),
        "sha256": row["sha256"],
    }


@router.get("/skills/library")
def library(db: DB, user: User, kind: str | None = None, kinds: str | None = None):
    clause, args = kind_clause(filter_kinds(kind, kinds))
    return [
        dict(row)
        for row in db.execute(
            f"SELECT {SUMMARY} {SOURCE} WHERE v.state='published'{clause} "
            "ORDER BY v.updated_at DESC,v.id DESC",
            args,
        )
    ]


@router.get("/skills/mine")
def mine(db: DB, user: User, kind: str | None = None, kinds: str | None = None):
    clause, args = kind_clause(filter_kinds(kind, kinds))
    return [
        dict(row)
        for row in db.execute(
            f"SELECT {SUMMARY}, v.note {SOURCE} WHERE v.author_id=?{clause} ORDER BY v.id DESC",
            (user["id"], *args),
        )
    ]


@router.get("/skills/review")
def queue(db: DB, user: Reviewer, kind: str | None = None, kinds: str | None = None):
    clause, args = kind_clause(filter_kinds(kind, kinds))
    return [
        dict(row)
        for row in db.execute(
            f"SELECT {SUMMARY} {SOURCE} WHERE v.state='pending'{clause} ORDER BY v.id", args
        )
    ]


@router.post("/skills/{slug}/versions", status_code=201)
async def submit(
    slug: Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9._-]{0,63}$")],
    request: Request,
    db: DB,
    user: User,
    category: str = "",
    kind: str | None = Query(None),
    plugin_type: str | None = Query(None),
):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "包超过 50 MiB")
        data.extend(chunk)
    visibility = load_hub_visibility(db)
    category_map = {
        "SKILL": [item["key"] for item in visibility["skill_categories"]],
        "PLUGIN": [item["key"] for item in visibility["plugin_categories"]],
    }
    package = await run_in_threadpool(validate_package, data, kind, plugin_type, category_map)
    if category:
        if category not in category_map[package["kind"]]:
            raise HTTPException(422, "未知分类")
        package["category"] = category

    def save():
        db.execute("INSERT OR IGNORE INTO skills VALUES(?,?)", (slug, user["id"]))
        owner = db.execute("SELECT owner_id FROM skills WHERE slug=?", (slug,)).fetchone()[0]
        if owner != user["id"] and user["role"] != "admin":
            raise HTTPException(403, "此标识已被占用，仅原作者或管理员可更新")
        try:
            row = db.execute(
                """INSERT INTO versions(slug,version,name,description,category,author_id,state,
                skill_md,files,sha256,package,kind,plugin_type)
                VALUES(:slug,:version,:name,:description,:category,:author_id,'pending',
                :skill_md,:files,:sha256,:package,:kind,:plugin_type)""",
                dict(package, slug=slug, author_id=user["id"]),
            )
        except IntegrityError:
            raise HTTPException(409, "已有版本待审或版本号重复") from None
        return {
            "id": row.lastrowid,
            "kind": package["kind"],
            "plugin_type": package["plugin_type"],
        }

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


class CategoryUpdate(BaseModel):
    category: str = Field(min_length=1, max_length=32)


@router.patch("/versions/{version_id}/category")
def update_category(version_id: int, body: CategoryUpdate, db: DB, user: Admin):
    row = db.execute("SELECT kind FROM versions WHERE id=?", (version_id,)).fetchone()
    if not row:
        raise HTTPException(404, "版本不存在")
    category = body.category.strip()
    visibility = load_hub_visibility(db)
    configured = (
        visibility["plugin_categories"]
        if row["kind"] == "PLUGIN"
        else visibility["skill_categories"]
    )
    if category != "uncategorized" and category not in {item["key"] for item in configured}:
        raise HTTPException(422, "未知分类")
    db.execute("UPDATE versions SET category=? WHERE id=?", (category, version_id))
    return {"id": version_id, "category": category}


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
