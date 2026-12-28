import hashlib
import io
import json
import tarfile
from contextlib import closing
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient

from skillhub.db import connect, initialize
from skillhub.main import app

API = "/api/v1"
ADMIN = {"email": "admin@example.com", "password": "test-password-1"}
AUTHOR = {"email": "author@example.com", "password": "test-password-2"}
HEADERS = {"X-SkillHub": "1"}


def package(version="1.0", extra=None):
    data = BytesIO()
    with ZipFile(data, "w") as z:
        z.writestr(
            "demo/SKILL.md",
            f"---\nname: Demo\ndescription: Sample\nversion: {version}\ncategory: office\n---\n# Private",
        )
        if extra:
            z.writestr(extra, "extra")
    return data.getvalue()


@pytest.fixture
def clients(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("ADMIN_EMAIL", ADMIN["email"])
    monkeypatch.setenv("ADMIN_PASSWORD", ADMIN["password"])
    with TestClient(app, headers=HEADERS) as admin, TestClient(app, headers=HEADERS) as author:
        assert admin.post(API + "/auth/login", json=ADMIN).status_code == 200
        assert admin.post(API + "/members", json={**AUTHOR, "role": "member"}).status_code == 201
        assert author.post(API + "/auth/login", json=AUTHOR).status_code == 200
        yield admin, author


def test_console_redirect():
    client = TestClient(app)
    for url in ("/console", "/console/"):
        response = client.get(url, follow_redirects=False)
        assert response.is_redirect
        assert response.headers["location"] == "/console/skills"


def test_spa_detail_routes():
    index = Path(__file__).resolve().parents[1] / "frontend" / "dist" / "index.html"
    if not index.is_file():
        pytest.skip("frontend build not available")
    client = TestClient(app)
    for url in ("/skills/demo", "/plugins/demo"):
        response = client.get(url)
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/html")


def test_complete_manifest_on_submit_and_upgrade(clients):
    admin, author = clients
    data = package(extra="__MACOSX/demo/._SKILL.md")
    vid = author.post(API + "/skills/demo/versions", content=data).json()["id"]
    url = f"{API}/versions/{vid}"
    with ZipFile(BytesIO(data)) as archive:
        files = [{"path": f.filename, "size": f.file_size} for f in archive.infolist()]
    assert admin.get(url).json()["files"] == files
    with closing(connect()) as db, db:
        db.execute("UPDATE versions SET files='[]' WHERE id=?", (vid,))
        db.execute("PRAGMA user_version = 0")
    initialize()
    assert admin.get(url).json()["files"] == files
    assert admin.get(url + "/download").content == data


def test_release_cycle(clients):
    admin, author = clients
    guest = TestClient(app)
    path = API + "/skills/demo/versions"
    data = package()
    version = author.post(path, content=data).json()["id"]
    url = f"{API}/versions/{version}"
    public = API + "/hub/public"
    assert guest.get(public).json()["items"] == []
    assert guest.get(url + "/download").status_code == 401
    assert guest.get(API + "/skills/library").status_code == 401
    assert author.post(path, content=package("2")).status_code == 409
    approve = {"action": "approve"}
    assert author.post(url + "/review", json=approve).status_code == 403
    assert admin.post(url + "/review", json=approve).status_code == 200
    assert admin.post(url + "/review", json=approve).status_code == 409
    row = guest.get(public, headers={"Host": "another.example.org"}).json()["items"][0]
    assert set(row) == {
        "slug",
        "name",
        "description",
        "version",
        "category",
        "updated_at",
        "kind",
        "plugin_type",
    }
    assert row["kind"] == "SKILL" and row["plugin_type"] is None
    assert row["category"] == "office"
    assert author.get(url + "/download").content == data
    detail = author.get(url).json()
    assert detail["sha256"] == hashlib.sha256(data).hexdigest()
    assert "# Private" in detail["skill_md"]
    assert author.post(path, content=data).status_code == 409
    update = package("2.0")
    next_id = author.post(path, content=update).json()["id"]
    review = f"{API}/versions/{next_id}/review"
    assert admin.post(review, json={"action": "reject"}).status_code == 422
    assert admin.post(review, json={"action": "reject", "note": "fix docs"}).status_code == 200
    assert author.get(API + "/skills/mine").json()[0]["note"] == "fix docs"
    retry = author.post(path, content=update).json()["id"]
    assert guest.get(public).json()["items"][0]["version"] == "1.0"
    assert admin.post(f"{API}/versions/{retry}/review", json=approve).status_code == 200
    assert author.get(API + "/skills/library").json()[0]["version"] == "2.0"
    assert len(author.get(url).json()["history"]) == 2
    assert admin.post(API + "/skills/demo/withdraw").status_code == 200
    assert guest.get(public).json()["items"] == []


def test_hub_visibility_settings(clients):
    admin, author = clients
    guest = TestClient(app)
    assert author.get(API + "/settings/hub").status_code == 403
    defaults = admin.get(API + "/settings/hub").json()
    assert defaults["show_skills"] is True and defaults["show_plugins"] is True
    assert [item["key"] for item in defaults["skill_categories"]] == [
        "legal",
        "finance",
        "education",
        "office",
        "general",
    ]
    assert [item["key"] for item in defaults["plugin_categories"]] == [
        "ui_enhancement",
        "connectors",
        "sessions_messages",
        "tools_capabilities",
        "notifications_integrations",
        "other",
    ]
    skill_id = author.post(API + "/skills/demo/versions", content=package()).json()["id"]
    assert (
        admin.post(f"{API}/versions/{skill_id}/review", json={"action": "approve"}).status_code
        == 200
    )
    plugin_data = tgz_bytes(
        {
            "package/package.json": json.dumps(DSH_BUNDLE),
            "package/skills/greet/SKILL.md": DSH_SKILL,
        }
    )
    plugin_id = author.post(API + "/skills/dsh-greet/versions", content=plugin_data).json()["id"]
    assert (
        admin.post(f"{API}/versions/{plugin_id}/review", json={"action": "approve"}).status_code
        == 200
    )
    public = guest.get(API + "/hub/public").json()
    assert public["show_skills"] is True and public["show_plugins"] is True
    assert {item["kind"] for item in public["items"]} == {"SKILL", "PLUGIN"}
    assert author.get(f"{API}/versions/{plugin_id}").json()["category"] == "other"
    detail = guest.get(API + "/hub/public/demo")
    assert detail.status_code == 200
    assert detail.json()["slug"] == "demo"
    assert detail.json()["content_available"] is False
    assert "skill_md" not in detail.json() and "files" not in detail.json()
    private = author.get(API + "/hub/public/demo")
    assert private.status_code == 200
    assert private.json()["content_available"] is True
    assert "# Private" in private.json()["skill_md"]
    assert private.json()["files"]
    assert guest.get(API + "/hub/public/missing").status_code == 404

    saved = admin.put(API + "/settings/hub", json={"show_skills": False, "show_plugins": True})
    assert saved.status_code == 200
    assert saved.json()["show_skills"] is False and saved.json()["show_plugins"] is True
    public = guest.get(API + "/hub/public").json()
    assert public["show_skills"] is False and public["show_plugins"] is True
    assert [item["kind"] for item in public["items"]] == ["PLUGIN"]
    assert guest.get(API + "/hub/public?kind=skill").json()["items"] == []
    assert guest.get(API + "/hub/public?kind=plugin").json()["items"][0]["slug"] == "dsh-greet"
    assert guest.get(API + "/hub/public/demo").status_code == 404
    assert guest.get(API + "/hub/public/dsh-greet").status_code == 200

    assert (
        admin.put(
            API + "/settings/hub", json={"show_skills": False, "show_plugins": False}
        ).status_code
        == 200
    )
    assert guest.get(API + "/hub/public").json()["items"] == []
    assert guest.get(API + "/hub/public?kinds=SKILL,PLUGIN").json()["items"] == []
    assert guest.get(API + "/hub/public/demo").status_code == 404
    assert guest.get(API + "/hub/public/dsh-greet").status_code == 404

    assert (
        admin.put(
            API + "/settings/hub", json={"show_skills": True, "show_plugins": False}
        ).status_code
        == 200
    )
    public = guest.get(API + "/hub/public").json()
    assert [item["kind"] for item in public["items"]] == ["SKILL"]
    assert guest.get(API + "/hub/public?kind=plugin").json()["items"] == []
    assert guest.get(API + "/hub/public/demo").status_code == 200
    assert guest.get(API + "/hub/public/dsh-greet").status_code == 404


def test_custom_categories_per_kind(clients):
    admin, author = clients
    guest = TestClient(app)
    skill_categories = [{"key": "custom_skill", "label": "自定义技能"}]
    plugin_categories = [{"key": "custom_plugin", "label": "自定义插件"}]
    saved = admin.put(
        API + "/settings/hub",
        json={
            "show_skills": True,
            "show_plugins": True,
            "skill_categories": skill_categories,
            "plugin_categories": plugin_categories,
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["skill_categories"] == skill_categories
    assert saved.json()["plugin_categories"] == plugin_categories
    assert guest.get(API + "/categories").json() == {
        "skill_categories": skill_categories,
        "plugin_categories": plugin_categories,
    }
    public = guest.get(API + "/hub/public").json()
    assert public["skill_categories"] == skill_categories
    assert public["plugin_categories"] == plugin_categories
    assert public["categories"] == skill_categories + plugin_categories

    assert (
        admin.put(
            API + "/settings/hub",
            json={
                "show_skills": True,
                "show_plugins": True,
                "skill_categories": [{"key": "Bad Key", "label": "x"}],
            },
        ).status_code
        == 422
    )
    assert (
        admin.put(
            API + "/settings/hub",
            json={
                "show_skills": True,
                "show_plugins": True,
                "plugin_categories": [{"key": "uncategorized", "label": "x"}],
            },
        ).status_code
        == 422
    )
    assert (
        admin.put(
            API + "/settings/hub",
            json={
                "show_skills": True,
                "show_plugins": True,
                "skill_categories": [
                    {"key": "dup", "label": "a"},
                    {"key": "dup", "label": "b"},
                ],
            },
        ).status_code
        == 422
    )

    assert (
        author.post(
            API + "/skills/custom-skill/versions?category=custom_plugin",
            content=package(),
        ).status_code
        == 422
    )
    created = author.post(
        API + "/skills/custom-skill/versions?category=custom_skill",
        content=package(),
    )
    assert created.status_code == 201, created.text
    assert author.get(f"{API}/versions/{created.json()['id']}").json()["category"] == "custom_skill"
    fallback = author.post(API + "/skills/fallback-skill/versions", content=package())
    assert fallback.status_code == 201
    assert (
        author.get(f"{API}/versions/{fallback.json()['id']}").json()["category"] == "uncategorized"
    )

    plugin_data = tgz_bytes(
        {
            "package/package.json": json.dumps(DSH_BUNDLE),
            "package/skills/greet/SKILL.md": DSH_SKILL,
        }
    )
    assert (
        author.post(
            API + "/skills/custom-plugin/versions?category=custom_skill",
            content=plugin_data,
        ).status_code
        == 422
    )
    plugin = author.post(
        API + "/skills/custom-plugin/versions?category=custom_plugin",
        content=plugin_data,
    )
    assert plugin.status_code == 201, plugin.text
    plugin_id = plugin.json()["id"]
    assert author.get(f"{API}/versions/{plugin_id}").json()["category"] == "custom_plugin"

    skill_id = created.json()["id"]
    skill_url = f"{API}/versions/{skill_id}/category"
    assert author.patch(skill_url, json={"category": "custom_skill"}).status_code == 403
    assert admin.patch(skill_url, json={"category": "custom_plugin"}).status_code == 422
    assert admin.patch(skill_url, json={"category": "custom_skill"}).json() == {
        "id": skill_id,
        "category": "custom_skill",
    }
    assert admin.patch(skill_url, json={"category": "uncategorized"}).status_code == 200
    assert author.get(f"{API}/versions/{skill_id}").json()["category"] == "uncategorized"

    plugin_url = f"{API}/versions/{plugin_id}/category"
    assert admin.patch(plugin_url, json={"category": "custom_skill"}).status_code == 422
    assert admin.patch(plugin_url, json={"category": "custom_plugin"}).status_code == 200
    assert author.get(f"{API}/versions/{plugin_id}").json()["category"] == "custom_plugin"
    assert (
        admin.patch(f"{API}/versions/99999/category", json={"category": "custom_skill"}).status_code
        == 404
    )


def test_roles_and_revocation(clients):
    admin, author = clients
    assert author.get(API + "/members").status_code == 403
    assert TestClient(app).post(API + "/auth/login", json=ADMIN).status_code == 403
    version = admin.post(API + "/skills/demo/versions", content=package()).json()["id"]
    url = f"{API}/versions/{version}"
    assert author.get(url).status_code == 404
    assert author.get(url + "/download").status_code == 404
    assert admin.post(url + "/review", json={"action": "approve"}).status_code == 403
    mid = author.get(API + "/auth/me").json()["id"]
    change = f"{API}/members/{mid}"
    assert admin.patch(change, json={"role": "reviewer", "active": True}).status_code == 200
    assert author.post(url + "/review", json={"action": "approve"}).status_code == 200
    assert author.post(API + "/skills/demo/versions", content=package("2")).status_code == 403
    assert admin.patch(change, json={"role": "member", "active": False}).status_code == 200
    assert author.get(url + "/download").status_code == 401
    assert author.post(API + "/auth/login", json=AUTHOR).status_code == 401


def test_invalid_packages(clients):
    admin, _ = clients
    for data in [b"not zip", package(extra="../outside"), package("invalid")]:
        assert admin.post(API + "/skills/demo/versions", content=data).status_code == 422
    assert admin.get(API + "/skills/review").json() == []


def test_login_rate_limit(clients):
    credentials = {"email": "throttle@example.com", "password": "Throttle-pass-123"}
    wrong = {**credentials, "password": "Wrong-password-123"}
    with TestClient(app, headers=HEADERS) as client:
        for _ in range(5):
            assert client.post(API + "/auth/login", json=wrong).status_code == 401
        blocked = client.post(API + "/auth/login", json=credentials)
        assert blocked.status_code == 429
        assert blocked.headers["Retry-After"].isdigit()


def test_registration_requires_admin_approval(clients):
    admin, _ = clients
    applicant = {"email": "new@example.com", "password": "New-password-123"}
    with TestClient(app, headers=HEADERS) as guest:
        assert guest.post(API + "/auth/register", json=applicant).status_code == 201
        assert guest.post(API + "/auth/register", json=applicant).status_code == 409
        assert (
            guest.post(
                API + "/auth/register",
                json={"email": "short@example.com", "password": "short"},
            ).status_code
            == 422
        )
        weak = guest.post(
            API + "/auth/register",
            json={"email": "weak@example.com", "password": "onlylowercase1"},
        )
        assert weak.status_code == 422
        assert "密码不满足策略" in weak.json()["detail"]
        login = guest.post(API + "/auth/login", json=applicant)
        assert login.status_code == 403
        assert "审核" in login.json()["detail"]
        pending = next(
            m for m in admin.get(API + "/members").json() if m["email"] == applicant["email"]
        )
        assert pending["approved"] == 0 and pending["role"] == "member"
        assert admin.get(API + "/auth/me").status_code == 200
        approved = admin.patch(
            f"{API}/members/{pending['id']}",
            json={"role": "member", "active": True, "approved": True},
        )
        assert approved.status_code == 200
        assert guest.post(API + "/auth/login", json=applicant).status_code == 200
        assert guest.get(API + "/auth/me").json()["email"] == applicant["email"]


def test_reject_pending_registration(clients):
    admin, _ = clients
    applicant = {"email": "rejected@example.com", "password": "New-password-123"}
    with TestClient(app, headers=HEADERS) as guest:
        assert guest.post(API + "/auth/register", json=applicant).status_code == 201
        pending = next(
            m for m in admin.get(API + "/members").json() if m["email"] == applicant["email"]
        )
        assert admin.delete(f"{API}/members/{pending['id']}").status_code == 200
        assert guest.post(API + "/auth/login", json=applicant).status_code == 401
        assert guest.post(API + "/auth/register", json=applicant).status_code == 201
        approved_id = next(
            m for m in admin.get(API + "/members").json() if m["email"] == "author@example.com"
        )["id"]
        assert admin.delete(f"{API}/members/{approved_id}").status_code == 404


def test_email_settings_and_registration_notifications(clients, monkeypatch):
    from skillhub import mail

    admin, author = clients
    sent = []
    monkeypatch.setattr(
        mail, "send_email", lambda config, to, subject, body: sent.append((to, subject)) or True
    )
    tested = []
    monkeypatch.setattr(mail, "send_test_email", lambda config, to: tested.append(to) or None)
    guest = TestClient(app, headers=HEADERS)
    assert guest.get(API + "/auth/register-config").json() == {"email_enabled": False}
    assert author.get(API + "/settings/email").status_code == 403
    assert admin.put(API + "/settings/email", json={"enabled": True}).status_code == 422
    settings = {
        "enabled": True,
        "host": "smtp.example.com",
        "port": 465,
        "encryption": "ssl",
        "username": "noreply@example.com",
        "password": "secret",
        "sender": "",
        "notify_email": "",
    }
    saved = admin.put(API + "/settings/email", json=settings)
    assert saved.status_code == 200
    body = saved.json()
    assert body["enabled"] is True and body["password_set"] is True
    assert "password" not in body
    assert guest.get(API + "/auth/register-config").json() == {"email_enabled": True}
    assert admin.post(API + "/settings/email/test").json() == {"sent": True}
    assert tested == ["admin@example.com"]

    applicant = {"email": "notify@example.com", "password": "Notify-password-1"}
    assert guest.post(API + "/auth/register", json=applicant).status_code == 201
    assert sorted(sent) == sorted(
        [
            ("notify@example.com", "SkillHub 注册申请已提交"),
            ("admin@example.com", "SkillHub 新的注册申请待审批"),
        ]
    )
    sent.clear()
    pending = next(
        m for m in admin.get(API + "/members").json() if m["email"] == applicant["email"]
    )
    assert (
        admin.patch(
            f"{API}/members/{pending['id']}",
            json={"role": "member", "active": True, "approved": True},
        ).status_code
        == 200
    )
    assert sent == [("notify@example.com", "SkillHub 注册申请已通过")]
    sent.clear()

    rejected = {"email": "nope@example.com", "password": "Reject-password-1"}
    assert guest.post(API + "/auth/register", json=rejected).status_code == 201
    sent.clear()
    rejected_id = next(
        m for m in admin.get(API + "/members").json() if m["email"] == rejected["email"]
    )["id"]
    assert admin.delete(f"{API}/members/{rejected_id}").status_code == 200
    assert sent == [("nope@example.com", "SkillHub 注册申请未通过")]
    sent.clear()

    assert (
        admin.put(API + "/settings/email", json={**settings, "enabled": False}).status_code == 200
    )
    assert guest.get(API + "/auth/register-config").json() == {"email_enabled": False}
    quiet = {"email": "quiet@example.com", "password": "Quiet-password-1"}
    assert guest.post(API + "/auth/register", json=quiet).status_code == 201
    assert sent == []


def zip_bytes(entries: dict[str, str | bytes]) -> bytes:
    data = BytesIO()
    with ZipFile(data, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return data.getvalue()


def tgz_bytes(entries: dict[str, str | bytes]) -> bytes:
    data = BytesIO()
    with tarfile.open(fileobj=data, mode="w:gz") as archive:
        for name, content in entries.items():
            raw = content.encode() if isinstance(content, str) else content
            info = tarfile.TarInfo(name)
            info.size = len(raw)
            archive.addfile(info, BytesIO(raw))
    return data.getvalue()


DSH_BUNDLE = {
    "name": "dsh-greet",
    "version": "0.2.8",
    "description": "A DSH bundle",
    "author": "Randa",
    "dsh": {"bundle": {"patch": ["./cordis.patch.yml"]}},
}
DSH_SKILL = "---\nname: greet\ndescription: Say hi\n---\n\nHi.\n"
PLUGIN_JSON = {
    "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    "name": "greet",
    "version": "1.2.3",
    "description": "A greeting plugin",
    "author": "Randa",
}
EXTENSION_ID = "auto-list"


def extension_json(**overrides):
    data = {
        "id": EXTENSION_ID,
        "name": "Auto List",
        "description": "Smart list typing",
        "version": "0.2.1",
        "author": "asorourx",
        "assets": {"scripts": ["assets/auto-list.js"], "stylesheets": []},
        "capabilities": ["manifest-bundle"],
        "screenshots": [],
        "permissions": {"network_external": False},
    }
    data.update(overrides)
    return json.dumps(data)


def runtime_manifest(entry_overrides=None):
    entry = {
        "id": EXTENSION_ID,
        "name": "测井解释",
        "description": "多井浏览",
        "scripts": ["app.js"],
        "stylesheets": ["app.css"],
    }
    entry.update(entry_overrides or {})
    return json.dumps({"extensions": [entry]})


def test_dsh_bundle_tgz_submit_and_release(clients):
    admin, author = clients
    data = tgz_bytes(
        {
            "package/package.json": json.dumps(DSH_BUNDLE),
            "package/skills/greet/SKILL.md": DSH_SKILL,
            "package/README.md": "# Greet\n\nDSH usage.",
        }
    )
    path = API + "/skills/dsh-greet/versions"
    response = author.post(path, content=data)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["kind"] == "PLUGIN" and body["plugin_type"] == "DSH"
    version = body["id"]
    detail = author.get(f"{API}/versions/{version}").json()
    assert detail["kind"] == "PLUGIN" and detail["plugin_type"] == "DSH"
    assert detail["name"] == "dsh-greet" and detail["version"] == "0.2.8"
    assert "# Greet" in detail["skill_md"]
    assert sorted(f["path"] for f in detail["files"]) == [
        "README.md",
        "package.json",
        "skills/greet/SKILL.md",
    ]
    downloaded = author.get(f"{API}/versions/{version}/download").content
    with ZipFile(io.BytesIO(downloaded)) as archive:
        assert sorted(archive.namelist()) == [
            "README.md",
            "package.json",
            "skills/greet/SKILL.md",
        ]
        assert json.loads(archive.read("package.json"))["name"] == "dsh-greet"
    mine = author.get(API + "/skills/mine").json()
    assert mine[0]["kind"] == "PLUGIN" and mine[0]["plugin_type"] == "DSH"
    assert (
        admin.post(f"{API}/versions/{version}/review", json={"action": "approve"}).status_code
        == 200
    )
    public = TestClient(app).get(API + "/hub/public").json()["items"]
    assert public[0]["kind"] == "PLUGIN" and public[0]["plugin_type"] == "DSH"
    assert (
        TestClient(app).get(API + "/hub/public?kind=plugin").json()["items"][0]["slug"]
        == "dsh-greet"
    )
    assert TestClient(app).get(API + "/hub/public?kind=skill").json()["items"] == []
    assert [s["slug"] for s in author.get(API + "/skills/library?kind=plugin").json()] == [
        "dsh-greet"
    ]
    assert author.get(API + "/skills/library?kind=skill").json() == []


def test_dsh_agent_plugin_json_and_plugin_type_mismatch(clients):
    admin, author = clients
    data = zip_bytes(
        {
            "greet/plugin.json": json.dumps(PLUGIN_JSON),
            "greet/skills/greet/SKILL.md": DSH_SKILL,
            "greet/README.md": "# Greet plugin",
        }
    )
    path = API + "/skills/greet/versions"
    assert author.post(path + "?kind=plugin&plugin_type=QBUILDER", content=data).status_code == 422
    response = author.post(path + "?kind=plugin", content=data)
    assert response.status_code == 201, response.text
    assert response.json()["plugin_type"] == "DSH"
    detail = author.get(f"{API}/versions/{response.json()['id']}").json()
    assert detail["name"] == "greet" and detail["version"] == "1.2.3"
    assert detail["description"] == "A greeting plugin"
    assert detail["plugin_type"] == "DSH"
    empty = zip_bytes({"greet/plugin.json": json.dumps(PLUGIN_JSON)})
    assert (
        author.post(API + "/skills/greet-empty/versions?kind=plugin", content=empty).status_code
        == 422
    )
    assert author.post(path + "?kind=skill", content=data).status_code == 422


def test_qbuilder_extension_json_with_manifest(clients):
    admin, author = clients
    data = zip_bytes(
        {
            f"{EXTENSION_ID}/extension.json": extension_json(),
            f"{EXTENSION_ID}/manifest.json": json.dumps(
                {
                    "extensions": [
                        {
                            "id": EXTENSION_ID,
                            "scripts": ["assets/auto-list.js"],
                            "stylesheets": [],
                        }
                    ]
                }
            ),
            f"{EXTENSION_ID}/assets/auto-list.js": "console.log('ok')",
            f"{EXTENSION_ID}/README.md": "# Auto List",
        }
    )
    path = API + f"/skills/{EXTENSION_ID}/versions"
    response = author.post(path + "?kind=plugin", content=data)
    assert response.status_code == 201, response.text
    assert response.json()["plugin_type"] == "QBUILDER"
    detail = author.get(f"{API}/versions/{response.json()['id']}").json()
    assert detail["name"] == "Auto List" and detail["version"] == "0.2.1"
    assert detail["kind"] == "PLUGIN" and detail["plugin_type"] == "QBUILDER"
    assert detail["skill_md"].startswith("# Auto List")
    assert sorted(f["path"] for f in detail["files"]) == [
        f"{EXTENSION_ID}/README.md",
        f"{EXTENSION_ID}/assets/auto-list.js",
        f"{EXTENSION_ID}/extension.json",
        f"{EXTENSION_ID}/manifest.json",
    ]
    assert (
        admin.post(
            f"{API}/versions/{response.json()['id']}/review", json={"action": "approve"}
        ).status_code
        == 200
    )
    assert author.get(API + "/skills/library").json()[0]["plugin_type"] == "QBUILDER"
    bad_ext = zip_bytes(
        {
            "auto-list/extension.json": extension_json(id="Auto_List"),
            "auto-list/assets/auto-list.js": "ok",
        }
    )
    assert (
        author.post(API + "/skills/bad-qb/versions?kind=plugin", content=bad_ext).status_code == 422
    )
    missing_asset = zip_bytes({"auto-list/extension.json": extension_json()})
    assert (
        author.post(
            API + "/skills/missing-qb/versions?kind=plugin", content=missing_asset
        ).status_code
        == 422
    )


def test_qbuilder_runtime_only_manifest_reparents_under_id(clients):
    admin, author = clients
    data = zip_bytes(
        {
            "manifest.json": runtime_manifest(),
            "app.js": "console.log('ok')",
            "app.css": "body{}",
            "README.md": "# 测井解释\n",
        }
    )
    response = author.post(API + "/skills/well-log-studio/versions", content=data)
    assert response.status_code == 201, response.text
    assert response.json()["plugin_type"] == "QBUILDER"
    detail = author.get(f"{API}/versions/{response.json()['id']}").json()
    assert detail["name"] == "测井解释" and detail["version"] == "0.0.0"
    assert detail["skill_md"] == "# 测井解释\n"
    assert sorted(f["path"] for f in detail["files"]) == [
        f"{EXTENSION_ID}/README.md",
        f"{EXTENSION_ID}/app.css",
        f"{EXTENSION_ID}/app.js",
        f"{EXTENSION_ID}/manifest.json",
    ]
    downloaded = author.get(f"{API}/versions/{response.json()['id']}/download").content
    with ZipFile(io.BytesIO(downloaded)) as archive:
        assert all(name.startswith(f"{EXTENSION_ID}/") for name in archive.namelist())
    bad = zip_bytes({"manifest.json": json.dumps({"extensions": []})})
    assert author.post(API + "/skills/bad/versions?kind=plugin", content=bad).status_code == 422


def test_invalid_plugins_and_kind_conflicts(clients):
    admin, author = clients
    assert (
        author.post(API + "/skills/demo/versions?kind=skill", content=package()).status_code == 201
    )
    assert (
        author.post(API + "/skills/plug/versions?kind=plugin", content=package("2")).status_code
        == 422
    )
    plugin = zip_bytes({"dsh-greet/package.json": json.dumps(DSH_BUNDLE)})
    assert author.post(API + "/skills/plug/versions?kind=skill", content=plugin).status_code == 422
    assert (
        author.post(API + "/skills/plug/versions?kind=plugin", content=b"not a zip").status_code
        == 422
    )
    assert (
        author.post(
            API + "/skills/plug/versions?kind=plugin", content=b"\x1f\x8bbroken"
        ).status_code
        == 422
    )
    bad_name = {**DSH_BUNDLE, "name": "Bad_Name"}
    bad = zip_bytes({"p/package.json": json.dumps(bad_name)})
    assert author.post(API + "/skills/plug/versions?kind=plugin", content=bad).status_code == 422
    no_manifest = zip_bytes({"hello/readme.txt": "hello"})
    assert (
        author.post(API + "/skills/plug/versions?kind=plugin", content=no_manifest).status_code
        == 422
    )
    assert author.post(API + "/skills/plug/versions?kind=other", content=plugin).status_code == 422
    assert admin.get(API + "/skills/review?kind=bad").status_code == 422
