"""LocalGO-owned password recovery, with Supabase Auth only as credential store.

The token is random, stored only as a SHA-256 digest, single-use and valid for
20 minutes. Postgres serializes request throttles across backend replicas.
"""

import asyncio
import hashlib
import hmac
import html
import re
import secrets
from email.message import EmailMessage
from email.utils import formataddr

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from .. import config
from ..mailer import _send
from ..postgrest import REST_URL, client, headers

router = APIRouter(prefix="/auth/password-reset", tags=["password reset"])
EMAIL_RE = re.compile(r"^[^\s@]{1,64}@[^\s@]{1,189}$")
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{40,100}$")
PUBLIC_MESSAGE = "If a LocalGO account uses that email, a reset link is on its way."
SECURITY_HEADERS = {
    "Cache-Control": "no-store, max-age=0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}


class ResetRequest(BaseModel):
    email: str


class ResetComplete(BaseModel):
    token: str
    password: str


def _configured() -> None:
    if not config.PASSWORD_RESET_CONFIGURED:
        raise HTTPException(503, "Password recovery is temporarily unavailable.")
    if not config.PASSWORD_RESET_PUBLIC_URL.startswith("https://") and not config.PASSWORD_RESET_PUBLIC_URL.startswith("http://localhost:"):
        raise HTTPException(503, "Password recovery is temporarily unavailable.")


def _fingerprint(value: str) -> str:
    return hmac.new(config.PASSWORD_RESET_PEPPER.encode(), value.encode(), hashlib.sha256).hexdigest()


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


async def _send_reset_email(email: str, token: str) -> None:
    link = f"{config.PASSWORD_RESET_PUBLIC_URL}/auth/password-reset#token={token}"
    message = EmailMessage()
    message["From"] = formataddr((config.SMTP_FROM_NAME, config.SMTP_FROM))
    message["To"] = email
    message["Subject"] = "Reset your LocalGO password"
    message.set_content(
        "Reset your LocalGO password using this link (valid for 20 minutes):\n\n"
        f"{link}\n\nIf you did not request this, you can ignore this email."
    )
    message.add_alternative(
        "<div style='font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:32px;color:#141b31'>"
        "<div style='font-size:32px;font-weight:800'>Local<span style='color:#ec6d29'>GO</span></div>"
        "<h1 style='font-size:26px;margin-top:32px'>Reset your password</h1>"
        "<p>Use the button below to choose a new password. This link expires in 20 minutes and works once.</p>"
        f"<a href='{html.escape(link, quote=True)}' style='display:inline-block;padding:14px 22px;"
        "background:#ec6d29;color:white;border-radius:12px;text-decoration:none;font-weight:bold'>"
        "Set a new password</a>"
        "<p style='color:#697386;font-size:13px;margin-top:28px'>If you did not request this, ignore this email.</p>"
        "</div>",
        subtype="html",
    )
    try:
        await asyncio.to_thread(_send, message)
    except Exception as exc:  # noqa: BLE001
        # The public request response remains identical for known/unknown users.
        print(f"[password-reset] mail delivery failed: {type(exc).__name__}")


@router.post("/request", status_code=202)
async def request_reset(body: ResetRequest, request: Request, background: BackgroundTasks):
    _configured()
    email = body.email.strip().lower()
    if len(email) > 254 or not EMAIL_RE.fullmatch(email):
        raise HTTPException(400, "Enter a valid email address.")
    token = secrets.token_urlsafe(32)
    ip = request.client.host if request.client else "unknown"
    payload = {
        "p_email": email,
        "p_email_fingerprint": _fingerprint("email:" + email),
        "p_ip_fingerprint": _fingerprint("ip:" + ip),
        "p_token_hash": _digest(token),
    }
    try:
        result = await client.post(
            f"{REST_URL}/rpc/issue_localgo_password_reset",
            headers=headers(service=True),
            json=payload,
        )
    except httpx.HTTPError:
        raise HTTPException(503, "Password recovery is temporarily unavailable.") from None
    if result.status_code != 200:
        print(f"[password-reset] issue RPC failed: {result.status_code}")
        raise HTTPException(503, "Password recovery is temporarily unavailable.")
    if result.json() is True:
        background.add_task(_send_reset_email, email, token)
    return {"message": PUBLIC_MESSAGE}


@router.post("/complete")
async def complete_reset(body: ResetComplete):
    _configured()
    if not TOKEN_RE.fullmatch(body.token):
        raise HTTPException(400, "This link is invalid or expired. Request a new one.")
    if len(body.password) < 12 or len(body.password) > 128:
        raise HTTPException(400, "Use a password between 12 and 128 characters.")
    if not re.search(r"[A-Z]", body.password) or not re.search(r"[a-z]", body.password) or not re.search(r"[0-9]", body.password):
        raise HTTPException(400, "Include an uppercase letter, a lowercase letter, and a number.")
    try:
        claimed = await client.post(
            f"{REST_URL}/rpc/claim_localgo_password_reset",
            headers=headers(service=True),
            json={"p_token_hash": _digest(body.token)},
        )
    except httpx.HTTPError:
        raise HTTPException(503, "Password recovery is temporarily unavailable.") from None
    if claimed.status_code != 200:
        print(f"[password-reset] claim RPC failed: {claimed.status_code}")
        raise HTTPException(503, "Password recovery is temporarily unavailable.")
    user_id = claimed.json()
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(400, "This link is invalid or expired. Request a new one.")
    try:
        updated = await client.put(
            f"{config.SUPABASE_URL}/auth/v1/admin/users/{user_id}",
            headers=headers(service=True),
            json={"password": body.password},
        )
    except httpx.HTTPError:
        raise HTTPException(503, "Could not update the password. Request a new link.") from None
    if updated.status_code != 200:
        print(f"[password-reset] admin update failed: {updated.status_code}")
        raise HTTPException(503, "Could not update the password. Request a new link.")
    return {"message": "Password updated. Sign in with your new password."}


@router.get("", response_class=HTMLResponse)
async def reset_page():
    _configured()
    page_nonce = secrets.token_urlsafe(16)
    page = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reset password · LocalGO</title><style>
*{box-sizing:border-box}body{margin:0;background:#f6f7fa;color:#141b31;font-family:Arial,sans-serif}
main{max-width:460px;margin:8vh auto;padding:28px;background:white;border-radius:22px;box-shadow:0 12px 36px #141b3114}
.brand{font-size:38px;font-weight:900;letter-spacing:-2px}.brand span{color:#ec6d29}
h1{font-size:30px;margin:30px 0 8px}p{color:#606a7e;line-height:1.5}label{display:block;font-weight:700;margin:24px 0 8px}
input{width:100%;padding:15px;border:1px solid #d5dbe5;border-radius:12px;font-size:16px}
button{width:100%;margin-top:24px;padding:16px;border:0;border-radius:12px;background:#ec6d29;color:white;font-size:16px;font-weight:800;cursor:pointer}
button:disabled{opacity:.55}.notice{min-height:24px;margin-top:16px}a{color:#c65118}
@media(max-width:520px){main{margin:0;min-height:100vh;border-radius:0;padding:32px 22px}}
</style></head><body><main><div class="brand">Local<span>GO</span></div>
<h1>Choose a new password</h1><p>Secure your account and get back to your local favourites.</p>
<form id="reset"><label for="password">New password</label>
<input id="password" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
<label for="confirm">Confirm new password</label>
<input id="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="128" required>
<button id="submit" type="submit">Reset password</button></form>
<p class="notice" id="notice" role="status"></p>
<p>Need another link? Open LocalGO and tap <strong>Forgot password?</strong></p></main>
<script nonce="__NONCE__">const token=new URLSearchParams(location.hash.slice(1)).get('token');
history.replaceState(null,'',location.pathname);
const notice=document.getElementById('notice'),form=document.getElementById('reset'),button=document.getElementById('submit');
if(!token){notice.textContent='This link is invalid. Request a new one in LocalGO.';form.hidden=true;}
form.addEventListener('submit',async e=>{e.preventDefault();
const password=document.getElementById('password').value;
if(password!==document.getElementById('confirm').value){notice.textContent='Passwords do not match.';return;}
button.disabled=true;notice.textContent='Updating your password…';
try{const r=await fetch('/auth/password-reset/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,password})});
const data=await r.json();notice.textContent=data.message||data.detail||'Could not reset your password.';
if(r.ok){form.hidden=true;}else{button.disabled=false;}}
catch{notice.textContent='Connection failed. Try again.';button.disabled=false;}});</script>
</body></html>""".replace("__NONCE__", page_nonce)
    return HTMLResponse(
        page,
        headers={
            **SECURITY_HEADERS,
            "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{page_nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'",
        },
    )
