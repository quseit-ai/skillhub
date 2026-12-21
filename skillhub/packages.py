"""Validate skill ZIPs without extracting user files to disk."""

import hashlib
import io
import json
import re
import stat
import zipfile
import zlib
from pathlib import PurePosixPath

import yaml
from fastapi import HTTPException

MAX_BYTES = 50 * 1024 * 1024
CATEGORIES = ("legal", "finance", "education", "office", "general")


def metadata(content: str):
    lines = content.splitlines()
    if not lines or lines[0].strip() != "---":
        raise HTTPException(422, "SKILL.md 缺少 YAML 元数据")
    try:
        end = next(i for i, line in enumerate(lines[1:], 1) if line.strip() == "---")
        header = "\n".join(lines[1:end])
        if len(header) > 16384 or any(
            isinstance(token, yaml.tokens.AliasToken) for token in yaml.scan(header)
        ):
            raise HTTPException(422, "元数据过长或包含 YAML 别名")
        fields = yaml.load(header, Loader=yaml.BaseLoader)
    except (StopIteration, yaml.YAMLError, RecursionError) as exc:
        raise HTTPException(422, "SKILL.md 元数据格式错误") from exc
    if not isinstance(fields, dict):
        raise HTTPException(422, "SKILL.md 元数据需要键值对")
    for key, limit in (("name", 255), ("description", 4000)):
        value = fields.get(key)
        if not isinstance(value, str) or not 0 < len(value.strip()) <= limit:
            raise HTTPException(422, f"请填写 {key}，最多 {limit} 字")
    version = fields.get("version", "0.0.0")
    if not isinstance(version, str) or not re.fullmatch(r"[0-9][0-9A-Za-z.+_-]{0,63}", version):
        raise HTTPException(422, "版本号应以数字开头，最多 64 个字符")
    return fields["name"].strip(), fields["description"].strip(), version, fields.get("category")


def file_manifest(archive: zipfile.ZipFile):
    return json.dumps(
        [{"path": f.filename, "size": f.file_size} for f in archive.infolist() if not f.is_dir()]
    )


def validate_package(data: bytes):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > 2000 or sum(f.file_size for f in entries) > 200 * 1024 * 1024:
                raise HTTPException(413, "解压后最多 200 MiB、2000 个条目")
            # Ignore desktop metadata only when locating SKILL.md, never in the review list.
            names = []
            paths = set()
            for entry in entries:
                name = entry.orig_filename
                if (
                    "\x00" in name
                    or "\\" in name
                    or ":" in name
                    or len(name) > 512
                    or any(part in ("", ".", "..") for part in name.removesuffix("/").split("/"))
                    or stat.S_ISLNK(entry.external_attr >> 16)
                    or entry.flag_bits & 1
                    or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or name.casefold() in paths
                ):
                    raise HTTPException(422, "包内存在非法路径、重复条目、链接或不支持的压缩格式")
                paths.add(name.casefold())
                if entry.is_dir():
                    continue
                if "__MACOSX" not in PurePosixPath(name).parts and PurePosixPath(name).name not in (
                    ".DS_Store",
                    "Thumbs.db",
                ):
                    names.append(name)
            root = "SKILL.md"
            if root not in names and names:
                prefix = names[0].split("/")[0] + "/"
                if all(n.startswith(prefix) for n in names):
                    root = prefix + "SKILL.md"
            if root not in names:
                raise HTTPException(422, "ZIP 根目录或唯一的顶层文件夹中需包含 SKILL.md")
            if archive.getinfo(root).file_size > 1024 * 1024:
                raise HTTPException(413, "SKILL.md 超过 1 MiB")
            if archive.testzip() is not None:
                raise HTTPException(422, "ZIP 文件校验失败")
            doc = archive.read(root).decode("utf-8-sig")
            files = file_manifest(archive)
    except (
        zipfile.BadZipFile,
        UnicodeError,
        RuntimeError,
        EOFError,
        zlib.error,
        ValueError,
    ) as exc:
        raise HTTPException(422, "请上传有效 ZIP，并使用 UTF-8 编写 SKILL.md") from exc
    name, description, version, category = metadata(doc)
    return dict(
        name=name,
        description=description,
        version=version,
        category=category if category in CATEGORIES else "uncategorized",
        skill_md=doc,
        files=files,
        sha256=hashlib.sha256(data).hexdigest(),
    )
