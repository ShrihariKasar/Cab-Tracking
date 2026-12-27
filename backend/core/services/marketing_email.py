import hashlib
import hmac
from urllib.parse import quote
from django.conf import settings


def sign_unsubscribe_token(email: str) -> str:
    return hmac.new(settings.UNSUBSCRIBE_SECRET.encode("utf-8"), email.lower().encode("utf-8"), hashlib.sha256).hexdigest()


def build_marketing_email(recipient_email: str, subject: str, body_html: str) -> dict:
    clean = recipient_email.strip().lower()
    token = sign_unsubscribe_token(clean)
    unsub_url = f"{settings.PUBLIC_BASE_URL}/api/compliance/unsubscribe?email={quote(clean)}&token={token}"
    html = (
        f"<div>{body_html}"
        f"<hr/><p style='font-size:12px;color:#555'>{settings.COMPANY_NAME} • {settings.COMPANY_POSTAL_ADDRESS}<br/>"
        f"<a href='{unsub_url}'>Unsubscribe from marketing emails</a></p></div>"
    )
    return {"to": clean, "from": settings.MARKETING_FROM_EMAIL, "subject": subject, "html": html, "unsubscribeUrl": unsub_url}
