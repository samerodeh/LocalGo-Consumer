"""Offline acceptance for LocalGO-owned recovery. No real mail or Auth calls."""

from types import SimpleNamespace

from app import config
from app.routers import password_reset


def _enabled(monkeypatch):
    monkeypatch.setattr(config, "PASSWORD_RESET_CONFIGURED", True)
    monkeypatch.setattr(config, "PASSWORD_RESET_PUBLIC_URL", "https://localgo.example")
    monkeypatch.setattr(config, "PASSWORD_RESET_PEPPER", "test-pepper-32-characters-minimum-value")


def test_unconfigured_reset_fails_clearly(client):
    response = client.post("/auth/password-reset/request", json={"email": "a@example.com"})
    assert response.status_code == 503


def test_request_is_generic_and_only_known_account_gets_mail(client, monkeypatch):
    _enabled(monkeypatch)
    sent = []
    calls = []

    async def fake_post(url, **kwargs):
        calls.append((url, kwargs["json"]))
        return SimpleNamespace(status_code=200, json=lambda: len(calls) == 1)

    async def fake_mail(email, token):
        sent.append((email, token))

    monkeypatch.setattr(password_reset.client, "post", fake_post)
    monkeypatch.setattr(password_reset, "_send_reset_email", fake_mail)
    first = client.post("/auth/password-reset/request", json={"email": "  User@Example.com  "})
    second = client.post("/auth/password-reset/request", json={"email": "unknown@example.com"})
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    assert [address for address, _ in sent] == ["user@example.com"]
    assert calls[0][1]["p_token_hash"] == password_reset._digest(sent[0][1])
    assert sent[0][1] not in str(calls)


def test_token_is_claimed_once_before_admin_password_update(client, monkeypatch):
    _enabled(monkeypatch)
    posts = []
    updates = []

    async def fake_post(url, **kwargs):
        posts.append(kwargs["json"])
        return SimpleNamespace(status_code=200, json=lambda: "e0e1c0de-0000-4000-8000-000000000001" if len(posts) == 1 else None)

    async def fake_put(url, **kwargs):
        updates.append((url, kwargs["json"]))
        return SimpleNamespace(status_code=200)

    monkeypatch.setattr(password_reset.client, "post", fake_post)
    monkeypatch.setattr(password_reset.client, "put", fake_put)
    body = {"token": "A" * 43, "password": "NewSecurePassword123"}
    first = client.post("/auth/password-reset/complete", json=body)
    second = client.post("/auth/password-reset/complete", json=body)
    assert first.status_code == 200
    assert second.status_code == 400
    assert posts[0]["p_token_hash"] == password_reset._digest(body["token"])
    assert updates == [(
        f"{config.SUPABASE_URL}/auth/v1/admin/users/e0e1c0de-0000-4000-8000-000000000001",
        {"password": body["password"]},
    )]


def test_reset_page_keeps_token_in_fragment_and_disables_referrers(client, monkeypatch):
    _enabled(monkeypatch)
    response = client.get("/auth/password-reset")
    assert response.status_code == 200
    assert "#token=" not in response.text
    assert "location.hash" in response.text
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "default-src 'none'" in response.headers["content-security-policy"]
