"""Validate skill and plugin packages without extracting user files to disk."""

import hashlib
import io
import json
import posixpath
import re
import stat
import tarfile
import zipfile
import zlib
from pathlib import PurePosixPath
from urllib.parse import unquote, urlsplit

import yaml
from fastapi import HTTPException

MAX_BYTES = 50 * 1024 * 1024
MAX_UNPACKED_BYTES = 200 * 1024 * 1024
MAX_ENTRIES = 2000
MANIFEST_BYTES = 1024 * 1024
CATEGORIES = ("legal", "finance", "education", "office", "general")
PLUGIN_CATEGORIES = (
    "ui_enhancement",
    "connectors",
    "sessions_messages",
    "tools_capabilities",
    "notifications_integrations",
    "other",
)
KINDS = ("SKILL", "PLUGIN")
PLUGIN_TYPES = ("DSH", "QBUILDER")

PLUGIN_NAME_RE = re.compile(r"^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?\Z")
EXTENSION_ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\Z")
EXTENSION_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?\Z")
PLUGIN_SCHEMA_RE = re.compile(
    r"^https://agent-plugins\.org/schemas/(1\.0\.\d+)/plugin\.schema\.json\Z"
)
VERSION_RE = re.compile(r"^\d+(\.\d+)*$")
NOISE_BASENAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}
NOISE_DIR = "__MACOSX"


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


def _noise(name: str) -> bool:
    path = PurePosixPath(name)
    return NOISE_DIR in path.parts or path.name in NOISE_BASENAMES


def _valid_name(name: str) -> bool:
    return not (
        "\x00" in name
        or "\\" in name
        or ":" in name
        or len(name) > 512
        or name.startswith("/")
        or any(part in ("", ".", "..") for part in name.removesuffix("/").split("/"))
    )


def _validate_zip_entries(archive: zipfile.ZipFile):
    entries = archive.infolist()
    if len(entries) > MAX_ENTRIES or sum(f.file_size for f in entries) > MAX_UNPACKED_BYTES:
        raise HTTPException(413, "解压后最多 200 MiB、2000 个条目")
    names = []
    paths = set()
    for entry in entries:
        name = entry.orig_filename
        if (
            not _valid_name(name)
            or stat.S_ISLNK(entry.external_attr >> 16)
            or entry.flag_bits & 1
            or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
            or name.casefold() in paths
        ):
            raise HTTPException(422, "包内存在非法路径、重复条目、链接或不支持的压缩格式")
        paths.add(name.casefold())
        if entry.is_dir():
            continue
        if not _noise(name):
            names.append(name)
    return names


def _inspect_zip(data: bytes):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = _validate_zip_entries(archive)
            if archive.testzip() is not None:
                raise HTTPException(422, "ZIP 文件校验失败")
            return names
    except HTTPException:
        raise
    except (
        zipfile.BadZipFile,
        RuntimeError,
        EOFError,
        zlib.error,
        ValueError,
    ) as exc:
        raise HTTPException(422, "请上传有效 ZIP 或 TGZ 包") from exc


def _wrapper_prefix(names):
    if not names:
        return ""
    first = names[0].split("/", 1)
    if len(first) != 2 or not first[0]:
        return ""
    prefix = first[0] + "/"
    if all(name.startswith(prefix) for name in names):
        return prefix
    return ""


def _read_entry(archive: zipfile.ZipFile, path: str, limit: int = MANIFEST_BYTES):
    try:
        info = archive.getinfo(path)
    except KeyError:
        return None
    if info.file_size > limit:
        raise HTTPException(413, f"{PurePosixPath(path).name} 超过 1 MiB")
    return archive.read(path)


def _json(raw: bytes, label: str):
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise HTTPException(422, f"{label} 不是合法 UTF-8 JSON") from exc


def _extract_runtime_entry(data):
    if isinstance(data, dict) and "extensions" in data:
        entries = data["extensions"]
    elif isinstance(data, list):
        entries = data
    elif (
        isinstance(data, dict)
        and isinstance(data.get("id"), str)
        and any(key in data for key in ("scripts", "stylesheets", "sidecar"))
    ):
        entries = [data]
    else:
        return None
    if not isinstance(entries, list) or len(entries) != 1:
        raise HTTPException(422, "manifest.json 的 extensions 必须恰好包含一项")
    entry = entries[0]
    if not isinstance(entry, dict):
        raise HTTPException(422, "manifest.json 的 extensions[0] 必须是对象")
    ext_id = entry.get("id")
    if not isinstance(ext_id, str) or not ext_id.strip():
        raise HTTPException(422, "manifest.json 的 id 缺失或不是字符串")
    ext_id = ext_id.strip()
    if len(ext_id) > 64 or not EXTENSION_ID_RE.match(ext_id):
        raise HTTPException(422, "manifest.json 的 id 须为小写连字符且不超过 64 字符")
    return {**entry, "id": ext_id}


def _probe_plugin(archive: zipfile.ZipFile, names, root: str):
    paths = set(names)
    ext = root + "extension.json" in paths
    plugin = root + "plugin.json" in paths
    manifest = root + "manifest.json"
    manifest_exists = manifest in paths
    runtime_entry = None
    if manifest_exists:
        raw = _read_entry(archive, manifest)
        if raw is not None:
            try:
                data = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError, RecursionError):
                data = None
            if data is not None:
                try:
                    runtime_entry = _extract_runtime_entry(data)
                except HTTPException:
                    runtime_entry = None
    dsh_bundle = False
    package_path = root + "package.json"
    if package_path in paths:
        raw = _read_entry(archive, package_path)
        if raw is not None:
            try:
                data = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError, RecursionError):
                data = None
            dsh = data.get("dsh") if isinstance(data, dict) else None
            bundle = dsh.get("bundle") if isinstance(dsh, dict) else None
            dsh_bundle = isinstance(bundle, dict)
    if ext:
        return "QBUILDER"
    if runtime_entry is not None:
        return "QBUILDER"
    if plugin or dsh_bundle:
        return "DSH"
    return None


def _has_skill_md(names, root: str) -> bool:
    paths = set(names)
    return "SKILL.md" in paths or root + "SKILL.md" in paths


def _tar_to_zip(data: bytes):
    buffer = io.BytesIO()
    entries = 0
    total = 0
    try:
        with (
            zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as out,
            tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive,
        ):
            for member in archive:
                name = member.name
                while name.startswith("./"):
                    name = name[2:]
                if name in ("", "."):
                    continue
                if member.isdir():
                    continue
                if not member.isreg() or not _valid_name(name):
                    raise HTTPException(422, "TGZ 包内存在非法路径或非普通文件")
                try:
                    name.encode("utf-8")
                except UnicodeEncodeError as exc:
                    raise HTTPException(422, "TGZ 包内文件名不是合法 UTF-8") from exc
                entries += 1
                if (
                    entries > MAX_ENTRIES
                    or member.size < 0
                    or total + member.size > MAX_UNPACKED_BYTES
                ):
                    raise HTTPException(413, "解压后最多 200 MiB、2000 个条目")
                total += member.size
                source = archive.extractfile(member)
                if source is None:
                    raise HTTPException(422, "TGZ 包文件读取失败")
                info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                remaining = member.size
                with out.open(info, "w") as target:
                    while remaining:
                        chunk = source.read(min(256 * 1024, remaining))
                        if not chunk:
                            raise HTTPException(422, "TGZ 包文件大小不一致")
                        target.write(chunk)
                        remaining -= len(chunk)
    except HTTPException:
        raise
    except (tarfile.TarError, OSError, EOFError, zlib.error, ValueError) as exc:
        raise HTTPException(422, "请上传有效 TGZ 包") from exc
    return buffer.getvalue()


def _repack(archive: zipfile.ZipFile, names, root: str, new_root: str):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as out:
        for name in names:
            relative = name[len(root) :] if root and name.startswith(root) else name
            info = zipfile.ZipInfo(new_root + relative, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            out.writestr(info, archive.read(name))
    return buffer.getvalue()


def _validate_skill(data: bytes, categories=CATEGORIES):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_ENTRIES or sum(f.file_size for f in entries) > MAX_UNPACKED_BYTES:
                raise HTTPException(413, "解压后最多 200 MiB、2000 个条目")
            names = []
            paths = set()
            for entry in entries:
                name = entry.orig_filename
                if (
                    not _valid_name(name)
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
    except HTTPException:
        raise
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
        category=category if category in categories else "uncategorized",
        skill_md=doc,
        files=files,
        sha256=hashlib.sha256(data).hexdigest(),
        package=data,
        kind="SKILL",
        plugin_type=None,
    )


def _safe_local_path(value):
    if not isinstance(value, str) or not value or value.startswith(("/", "\\")):
        return None
    if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*:", value):
        return None
    if "\\" in value or "\x00" in value:
        return None
    normalized = posixpath.normpath(value)
    if normalized in (".", "..") or normalized.startswith("../"):
        return None
    if any(segment.startswith(".") for segment in normalized.split("/")):
        return None
    return normalized if normalized == value else None


def _unquote_all(value: str) -> str:
    for _ in range(8):
        decoded = unquote(value)
        if decoded == value:
            return decoded
        value = decoded
    return value


def _runtime_asset_path(value, ext_id: str):
    if not isinstance(value, str) or not value.strip():
        raise HTTPException(422, "QBuilder 资源路径必须是非空字符串")
    try:
        parsed = urlsplit(value)
    except ValueError as exc:
        raise HTTPException(422, f"QBuilder 资源路径不安全: {value!r}") from exc
    if parsed.scheme or parsed.netloc or parsed.fragment:
        raise HTTPException(422, f"QBuilder 资源路径不安全: {value!r}")
    path = _unquote_all(parsed.path)
    prefix = f"/extensions/{ext_id}/"
    if path.startswith("/"):
        if path.startswith(prefix):
            relative = path[len(prefix) :]
        elif path.startswith("/static/"):
            return value, False
        else:
            raise HTTPException(422, f"QBuilder 资源路径不安全: {value!r}")
    else:
        relative = path
    safe = _safe_local_path(relative)
    if safe is None:
        raise HTTPException(422, f"QBuilder 资源路径不安全: {value!r}")
    return safe, True


def _check_local_asset(value, files, check):
    safe = _safe_local_path(value)
    if safe is None:
        raise HTTPException(422, f"QBuilder 资源路径不安全或不是包内相对路径: {value!r}")
    if check and safe not in files:
        raise HTTPException(422, f"assets 声明的文件不存在: {safe!r}")
    return safe


def _parse_extension_json(raw: bytes, files, warnings: list):
    data = _json(raw, "extension.json")
    if not isinstance(data, dict):
        raise HTTPException(422, "extension.json 顶层必须是 JSON 对象")
    for key in ("id", "name", "description", "version", "author"):
        value = data.get(key)
        if not isinstance(value, str) or not value.strip():
            raise HTTPException(422, f"extension.json 的 {key} 必须是非空字符串")
    ext_id = data["id"].strip()
    if len(ext_id) > 64 or not EXTENSION_ID_RE.match(ext_id):
        raise HTTPException(422, "extension.json 的 id 须为小写连字符且不超过 64 字符")
    version = data["version"].strip()
    if not EXTENSION_VERSION_RE.match(version):
        raise HTTPException(422, "extension.json 的 version 须为 semver")
    screenshots = data.get("screenshots")
    if not isinstance(screenshots, list):
        raise HTTPException(422, "extension.json 的 screenshots 必须是数组")
    capabilities = data.get("capabilities")
    if not isinstance(capabilities, list) or any(
        not isinstance(item, str) for item in capabilities
    ):
        raise HTTPException(422, "extension.json 的 capabilities 必须是字符串数组")
    permissions = data.get("permissions")
    if not isinstance(permissions, dict):
        raise HTTPException(422, "extension.json 的 permissions 必须是对象")
    assets = data.get("assets")
    if not isinstance(assets, dict):
        raise HTTPException(422, "extension.json 的 assets 必须是对象")
    scripts = assets.get("scripts")
    stylesheets = assets.get("stylesheets")
    if not isinstance(scripts, list) or not isinstance(stylesheets, list):
        raise HTTPException(422, "extension.json 的 assets.scripts / stylesheets 必须是数组")
    normalized_assets = {
        "scripts": [str(_check_local_asset(item, files, True)) for item in scripts],
        "stylesheets": [str(_check_local_asset(item, files, True)) for item in stylesheets],
    }
    for key in ("lifecycle", "post_install"):
        value = data.get(key)
        if value is not None and not isinstance(value, dict):
            raise HTTPException(422, f"extension.json 的 {key} 必须是对象")
    sidecar = data.get("sidecar")
    declared = "loopback-sidecar" in capabilities
    if declared and not isinstance(sidecar, dict):
        raise HTTPException(422, "声明 loopback-sidecar 能力时必须提供 sidecar 块")
    if sidecar is not None and not isinstance(sidecar, dict):
        raise HTTPException(422, "extension.json 的 sidecar 必须是对象")
    if sidecar is not None and not declared:
        raise HTTPException(422, "sidecar 块存在但未声明 loopback-sidecar 能力")
    if sidecar is not None:
        if sidecar.get("type") != "loopback":
            raise HTTPException(422, "sidecar.type 必须是 loopback")
        origin = sidecar.get("origin")
        try:
            parsed = urlsplit(origin) if isinstance(origin, str) else None
        except ValueError:
            parsed = None
        if (
            parsed is None
            or parsed.scheme not in ("http", "https")
            or parsed.hostname not in ("127.0.0.1", "localhost", "::1")
            or parsed.path not in ("", "/")
            or parsed.query
            or parsed.fragment
            or parsed.username
            or parsed.password
        ):
            raise HTTPException(422, "sidecar.origin 必须是 loopback http(s) 源")
        health_path = sidecar.get("health_path")
        if (
            not isinstance(health_path, str)
            or not health_path.startswith("/")
            or "?" in health_path
            or "#" in health_path
        ):
            raise HTTPException(422, "sidecar.health_path 必须是以 / 开头的绝对路径")
        if sidecar.get("proxy_auth") not in ("legacy", "token-v1"):
            raise HTTPException(422, "sidecar.proxy_auth 必须是 legacy 或 token-v1")
        runtime = sidecar.get("runtime")
        if not isinstance(runtime, dict) or runtime.get("kind") not in ("vendored", "external"):
            raise HTTPException(422, "sidecar.runtime.kind 必须是 vendored 或 external")
        if runtime["kind"] == "external" and not isinstance(runtime.get("repository"), str):
            raise HTTPException(422, "external sidecar 必须提供 runtime.repository")
        if runtime["kind"] == "vendored":
            runtime_path = runtime.get("path")
            if not isinstance(runtime_path, str) or not (
                runtime_path in files
                or any(path.startswith(runtime_path.rstrip("/") + "/") for path in files)
            ):
                raise HTTPException(
                    422, "vendored sidecar 的 runtime.path 必须是包内存在的相对目录"
                )
    return {
        "id": ext_id,
        "name": data["name"].strip(),
        "description": data["description"].strip(),
        "version": version,
        "author": data["author"].strip(),
        "assets": normalized_assets,
        "capabilities": capabilities,
        "permissions": permissions,
        "sidecar": sidecar,
        "screenshots": screenshots,
    }


def _parse_runtime_extension(entry: dict, files):
    ext_id = entry["id"]
    raw_name = entry.get("name")
    name = raw_name.strip() if isinstance(raw_name, str) and raw_name.strip() else ext_id
    raw_description = entry.get("description")
    description = raw_description.strip() if isinstance(raw_description, str) else ""
    raw_version = entry.get("version")
    version = "0.0.0"
    if isinstance(raw_version, str) and EXTENSION_VERSION_RE.match(raw_version.strip()):
        version = raw_version.strip()
    raw_author = entry.get("author")
    author = raw_author.strip() if isinstance(raw_author, str) and raw_author.strip() else None
    assets = {}
    for field in ("scripts", "stylesheets"):
        items = entry.get(field)
        if items is None:
            assets[field] = []
            continue
        if not isinstance(items, list) or any(not isinstance(item, str) for item in items):
            raise HTTPException(422, f"manifest.json 的 {field} 必须是字符串数组")
        normalized = []
        for item in items:
            stored, local = _runtime_asset_path(item, ext_id)
            if local and stored not in files:
                raise HTTPException(422, f"assets 声明的文件不存在: {stored!r}")
            normalized.append(stored)
        assets[field] = normalized
    permissions = entry.get("permissions")
    if not isinstance(permissions, dict):
        permissions = {}
    return {
        "id": ext_id,
        "name": name,
        "description": description,
        "version": version,
        "author": author,
        "assets": assets,
        "capabilities": (["manifest-bundle"] if assets["scripts"] or assets["stylesheets"] else [])
        + (["loopback-sidecar"] if isinstance(entry.get("sidecar"), dict) else []),
        "permissions": permissions,
        "sidecar": entry.get("sidecar") if isinstance(entry.get("sidecar"), dict) else None,
        "screenshots": [],
    }


def _parse_npm_bundle(raw: bytes, warnings: list):
    data = _json(raw, "package.json")
    if not isinstance(data, dict):
        raise HTTPException(422, "package.json 顶层必须是 JSON 对象")
    dsh = data.get("dsh")
    bundle = dsh.get("bundle") if isinstance(dsh, dict) else None
    if not isinstance(bundle, dict):
        raise HTTPException(422, "package.json 未声明 dsh.bundle，不是 DSH 插件包")
    patch = bundle.get("patch")
    patch_ok = isinstance(patch, str) and bool(patch.strip())
    if isinstance(patch, list):
        patch_ok = any(isinstance(item, str) and item.strip() for item in patch)
    if not patch_ok:
        warnings.append("bundle_patch_missing")
    name = data.get("name")
    if not isinstance(name, str) or not PLUGIN_NAME_RE.match(name) or "--" in name or ".." in name:
        raise HTTPException(422, "package.json 的 name 须为不带 scope 的 npm 包名")
    description = data.get("description")
    if not isinstance(description, str):
        description = ""
    author = data.get("author")
    if isinstance(author, dict):
        author = author.get("name") if isinstance(author.get("name"), str) else None
    if not isinstance(author, str) or not author.strip():
        author = None
    version = data.get("version")
    if version is None:
        version = "0.0.0"
    elif not isinstance(version, str) or not VERSION_RE.match(version.strip()):
        warnings.append("package_version_invalid")
        version = "0.0.0"
    else:
        version = version.strip()
    return {
        "name": name,
        "description": description,
        "version": version,
        "author": author,
        "category": data.get("category"),
    }


def _parse_plugin_json(raw: bytes, warnings: list):
    data = _json(raw, "plugin.json")
    if not isinstance(data, dict):
        raise HTTPException(422, "plugin.json 顶层必须是 JSON 对象")
    schema = data.get("$schema")
    if not isinstance(schema, str) or not PLUGIN_SCHEMA_RE.match(schema):
        raise HTTPException(422, "不支持的 Agent Plugins $schema（仅支持 1.0.x）")
    name = data.get("name")
    if not isinstance(name, str) or not PLUGIN_NAME_RE.match(name) or "--" in name or ".." in name:
        raise HTTPException(422, "plugin.json 的 name 不合法")
    description = data.get("description")
    if not isinstance(description, str):
        description = ""
    author = data.get("author")
    if not isinstance(author, str) or not author.strip():
        author = None
    version = data.get("version")
    if version is None:
        version = "0.0.0"
    elif not isinstance(version, str) or not VERSION_RE.match(version.strip()):
        warnings.append("plugin_version_invalid")
        version = "0.0.0"
    else:
        version = version.strip()
    return {
        "name": name,
        "description": description,
        "version": version,
        "author": author,
        "category": data.get("category"),
    }


def _plugin_doc(name, description, plugin_type, version, author, readme):
    if readme:
        try:
            return readme.decode("utf-8-sig")
        except UnicodeError as exc:
            raise HTTPException(422, "README.md 必须使用 UTF-8 编码") from exc
    label = "DSH 插件" if plugin_type == "DSH" else "QBuilder 扩展"
    lines = [f"# {name}", ""]
    if description:
        lines.extend([description, ""])
    lines.extend([f"- 类型：{label}", f"- 版本：{version}"])
    if author:
        lines.append(f"- 作者：{author}")
    return "\n".join(lines) + "\n"


def _validate_plugin(
    data: bytes,
    requested_type,
    warnings: list,
    categories=PLUGIN_CATEGORIES,
    default_category="other",
):
    gzip_input = data[:2] == b"\x1f\x8b"
    try:
        zip_data = _tar_to_zip(data) if gzip_input else data
        names = _inspect_zip(zip_data)
        with zipfile.ZipFile(io.BytesIO(zip_data)) as archive:
            root = _wrapper_prefix(names)
            detected = _probe_plugin(archive, names, root)
            if detected is None:
                paths = set(names)
                if root + "manifest.json" in paths:
                    raw = _read_entry(archive, root + "manifest.json")
                    if raw is not None:
                        data_json = _json(raw, "manifest.json")
                        _extract_runtime_entry(data_json)
                if _has_skill_md(names, root):
                    raise HTTPException(422, "这是技能包，请从提交技能入口提交")
                if requested_type == "DSH":
                    raise HTTPException(422, "包不是 DSH 插件包（缺少 plugin.json 或 dsh.bundle）")
                if requested_type == "QBUILDER":
                    raise HTTPException(
                        422, "包不是 QBUILDER 扩展包（缺少 extension.json 或 manifest.json）"
                    )
                raise HTTPException(
                    422,
                    "包内缺少插件清单（package.json 声明 dsh.bundle、plugin.json、"
                    "extension.json 或 manifest.json）",
                )
            if requested_type is not None and requested_type != detected:
                raise HTTPException(
                    422, f"插件类型与包内不一致（请求 {requested_type}，包内 {detected}）"
                )
            relative_files = {
                name[len(root) :] if root and name.startswith(root) else name for name in names
            }
            paths = set(names)
            if detected == "QBUILDER":
                if root + "extension.json" in paths:
                    raw = _read_entry(archive, root + "extension.json")
                    info = _parse_extension_json(raw or b"", relative_files, warnings)
                    manifest_path = root + "manifest.json"
                    if manifest_path in paths:
                        runtime = _json(_read_entry(archive, manifest_path) or b"", "manifest.json")
                        if not isinstance(runtime, dict):
                            raise HTTPException(422, "manifest.json 顶层必须是 JSON 对象")
                        extensions = runtime.get("extensions")
                        if not isinstance(extensions, list) or len(extensions) != 1:
                            raise HTTPException(422, "manifest.json 的 extensions 必须恰好包含一项")
                        entry = extensions[0]
                        if not isinstance(entry, dict) or entry.get("id") != info["id"]:
                            raise HTTPException(422, "manifest.json 的 id 与 extension.json 不一致")
                        for key in ("scripts", "stylesheets"):
                            if entry.get(key, []) != info["assets"][key]:
                                raise HTTPException(
                                    422,
                                    f"manifest.json 的 {key} 必须与 extension.json.assets.{key} 逐项相等",
                                )
                else:
                    raw = _read_entry(archive, root + "manifest.json")
                    if raw is None:
                        raise HTTPException(422, "QBuilder 扩展包缺少 manifest.json")
                    entry = _extract_runtime_entry(_json(raw, "manifest.json"))
                    if entry is None:
                        raise HTTPException(422, "manifest.json 不是 QBuilder 运行时清单")
                    info = _parse_runtime_extension(entry, relative_files)
                ext_id = info["id"]
                canonical_root = ext_id + "/"
                if not gzip_input and root == canonical_root:
                    canonical = zip_data
                else:
                    canonical = _repack(archive, names, root, canonical_root)
                readme_name = "README.md"
            else:
                if root + "plugin.json" in paths:
                    raw = _read_entry(archive, root + "plugin.json")
                    info = _parse_plugin_json(raw or b"", warnings)
                    has_skill = any(
                        re.match(r"^skills/[^/]+/SKILL\.md$", name) for name in relative_files
                    )
                    has_mcp = False
                    mcp_path = root + "mcp.json"
                    if mcp_path in paths:
                        try:
                            mcp = _json(_read_entry(archive, mcp_path) or b"", "mcp.json")
                        except HTTPException:
                            mcp = None
                        servers = mcp.get("mcpServers") if isinstance(mcp, dict) else None
                        has_mcp = isinstance(servers, dict) and bool(servers)
                    if not has_skill and not has_mcp:
                        raise HTTPException(
                            422, "插件至少需要一个 skills/<目录>/SKILL.md 或一个 MCP server"
                        )
                elif root + "package.json" in paths:
                    raw = _read_entry(archive, root + "package.json")
                    info = _parse_npm_bundle(raw or b"", warnings)
                else:
                    raise HTTPException(422, "DSH 插件包缺少 package.json 或 plugin.json")
                canonical_root = ""
                if not gzip_input and root == "":
                    canonical = zip_data
                else:
                    canonical = _repack(archive, names, root, "")
                readme_name = "README.md"
            readme_raw = _read_entry(archive, root + readme_name, limit=MANIFEST_BYTES)
    except HTTPException:
        raise
    except (
        zipfile.BadZipFile,
        RuntimeError,
        EOFError,
        zlib.error,
        ValueError,
    ) as exc:
        raise HTTPException(422, "请上传有效 ZIP 或 TGZ 包") from exc
    doc = _plugin_doc(
        info["name"],
        info["description"],
        detected,
        info["version"],
        info.get("author"),
        readme_raw,
    )
    with zipfile.ZipFile(io.BytesIO(canonical)) as archive:
        files = file_manifest(archive)
    category = info.get("category")
    if not isinstance(category, str) or category not in categories:
        category = (
            default_category
            if default_category in categories
            else (categories[0] if categories else "uncategorized")
        )
    return dict(
        name=info["name"],
        description=info["description"],
        version=info["version"],
        category=category,
        skill_md=doc,
        files=files,
        sha256=hashlib.sha256(canonical).hexdigest(),
        package=canonical,
        kind="PLUGIN",
        plugin_type=detected,
    )


def normalize_kind(value, plugin_type=None):
    kind = None
    if value is not None and str(value).strip():
        raw = str(value).strip().upper()
        if raw not in KINDS:
            raise HTTPException(422, "kind 仅支持 SKILL 或 PLUGIN")
        kind = raw
    if plugin_type is not None and str(plugin_type).strip():
        raw_type = str(plugin_type).strip().upper()
        if raw_type not in PLUGIN_TYPES:
            raise HTTPException(422, "plugin_type 仅支持 DSH 或 QBUILDER")
        if kind == "SKILL":
            raise HTTPException(422, "技能不支持 plugin_type")
        kind = "PLUGIN"
        return kind, raw_type
    return kind, None


def validate_package(data: bytes, kind=None, plugin_type=None, categories=None):
    requested_kind, requested_type = normalize_kind(kind, plugin_type)
    category_map = categories or {"SKILL": CATEGORIES, "PLUGIN": PLUGIN_CATEGORIES}
    skill_categories = category_map.get("SKILL", CATEGORIES)
    plugin_categories = category_map.get("PLUGIN", CATEGORIES)
    plugin_default = (
        "other"
        if "other" in plugin_categories
        else (plugin_categories[0] if plugin_categories else "uncategorized")
    )
    warnings = []
    if requested_kind == "SKILL":
        if data[:2] == b"\x1f\x8b":
            raise HTTPException(422, "技能包请上传 ZIP 文件")
        names = _inspect_zip(data)
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if _probe_plugin(archive, names, _wrapper_prefix(names)) is not None:
                raise HTTPException(422, "这是插件包，请从提交插件入口提交")
        return _validate_skill(data, skill_categories)
    if requested_kind == "PLUGIN":
        return _validate_plugin(data, requested_type, warnings, plugin_categories, plugin_default)
    if data[:2] == b"\x1f\x8b":
        return _validate_plugin(data, requested_type, warnings, plugin_categories, plugin_default)
    names = _inspect_zip(data)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        root = _wrapper_prefix(names)
        if _probe_plugin(archive, names, root) is not None:
            return _validate_plugin(
                data, requested_type, warnings, plugin_categories, plugin_default
            )
        if _has_skill_md(names, root):
            return _validate_skill(data, skill_categories)
    return _validate_plugin(data, requested_type, warnings, plugin_categories, plugin_default)
