import logging

logger = logging.getLogger(__name__)


def notify_all_admins(title: str, body: str, data: dict | None = None):
    # Hook for Firebase Cloud Messaging; logs cleanly when FCM credentials are not configured.
    logger.info("[FCM Admin Notification] %s: %s (%s)", title, body, data or {})
