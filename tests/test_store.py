import hashlib
from contextlib import closing
from io import BytesIO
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
    assert set(row) == {"slug", "name", "description", "version", "category", "updated_at"}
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
