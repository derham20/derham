"""Outgoing email over SMTP (the standard library's smtplib, run in a thread).

Off until SMTP_HOST is set: sends are then skipped and logged. Check a configuration with one test email:
    PYTHONPATH=src uv run python -m app.core.mail you@example.com
"""

import asyncio
import logging
import smtplib
import ssl
import sys
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from app.core.config import settings

log = logging.getLogger(__name__)

TIMEOUT = 20  # seconds, per SMTP step


class MailError(Exception):
    """The mail server couldn't be reached or refused the message."""


def mail_enabled() -> bool:
    """A host and a sender, and a password when there is a username (a relay may need no login)."""
    return bool(settings.smtp_host and settings.smtp_sender and (settings.smtp_password or not settings.smtp_username))


def build_message(to: str, subject: str, text: str, html: str | None = None,
                  images: dict[str, bytes] | None = None) -> EmailMessage:
    """Plain text, with an HTML alternative when given: mail clients that can't show HTML show the text.
    images are PNGs carried inside the email (so they show without hosting), each shown by the HTML as
    <img src="cid:NAME">."""
    sender = settings.smtp_sender
    msg = EmailMessage()
    msg["From"] = formataddr((settings.smtp_from_name, sender))
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)  # smtplib doesn't add it, and spam filters score its absence
    msg["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2] or None)
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
        html_part = msg.get_body(("html",))
        assert html_part is not None  # just added
        for name, data in (images or {}).items():
            html_part.add_related(data, "image", "png", cid=f"<{name}>", filename=f"{name}.png",
                                  disposition="inline")
    return msg


def _deliver(msg: EmailMessage) -> None:
    context = ssl.create_default_context()
    try:
        if settings.smtp_security == "ssl":
            server: smtplib.SMTP = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, context=context,
                                                    timeout=TIMEOUT)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=TIMEOUT)
        with server:
            if settings.smtp_security == "starttls":
                server.starttls(context=context)
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(msg)
    except (smtplib.SMTPException, OSError) as exc:
        raise MailError(f"Couldn't send the email ({type(exc).__name__}: {exc})") from exc


async def send_mail(to: str, subject: str, text: str, html: str | None = None,
                    images: dict[str, bytes] | None = None) -> bool:
    """Sends one email. Returns False when mail is off (nothing sent); raises MailError when sending fails."""
    if not mail_enabled():
        log.info("Mail is off (SMTP settings incomplete): not sending %r", subject)
        return False
    await asyncio.to_thread(_deliver, build_message(to, subject, text, html, images))
    log.info("Sent %r", subject)
    return True


async def _send_test(to: str) -> int:
    try:
        sent = await send_mail(to, "Derham test email", "If you can read this, Derham can send email.\n")
    except MailError as exc:
        print(exc)
        return 1
    if not sent:
        print("Mail is off: set SMTP_HOST, SMTP_USERNAME and SMTP_PASSWORD in .env")
        return 1
    print(f"Sent a test email to {to} from {settings.smtp_sender} via {settings.smtp_host}:{settings.smtp_port}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python -m app.core.mail you@example.com")
    sys.exit(asyncio.run(_send_test(sys.argv[1])))
