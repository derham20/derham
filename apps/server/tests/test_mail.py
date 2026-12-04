import asyncio
import smtplib

import pytest

from app.core import mail
from app.core.config import settings


class FakeSMTP:
    """Stands in for smtplib.SMTP / SMTP_SSL: records what a real server would have been asked to do."""
    sent: list = []
    calls: list = []
    fail: Exception | None = None

    def __init__(self, host, port, **kw):
        FakeSMTP.calls.append(("connect", host, port, "context" in kw))
        if FakeSMTP.fail:
            raise FakeSMTP.fail

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self, context=None):
        FakeSMTP.calls.append(("starttls",))

    def login(self, user, password):
        FakeSMTP.calls.append(("login", user, password))

    def send_message(self, msg):
        FakeSMTP.sent.append(msg)


@pytest.fixture
def smtp(monkeypatch):
    FakeSMTP.sent, FakeSMTP.calls, FakeSMTP.fail = [], [], None
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    for key, value in {"smtp_host": "mail.example.dz", "smtp_port": 465, "smtp_security": "ssl",
                       "smtp_username": "team@example.dz", "smtp_password": "pw", "smtp_from": ""}.items():
        monkeypatch.setattr(settings, key, value)
    return FakeSMTP


def test_mail_is_off_until_configured(smtp, monkeypatch):
    monkeypatch.setattr(settings, "smtp_password", "")  # a login with no password would only fail
    assert asyncio.run(mail.send_mail("a@b.dz", "Hi", "text")) is False
    monkeypatch.setattr(settings, "smtp_password", "pw")
    monkeypatch.setattr(settings, "smtp_host", "")
    assert asyncio.run(mail.send_mail("a@b.dz", "Hi", "text")) is False
    assert smtp.calls == [] and smtp.sent == []


def test_sends_over_ssl_with_login_and_an_html_alternative(smtp):
    assert asyncio.run(mail.send_mail("new@acme.dz", "Welcome", "Plain text", "<p>HTML</p>")) is True
    assert smtp.calls == [("connect", "mail.example.dz", 465, True), ("login", "team@example.dz", "pw")]
    [msg] = smtp.sent
    assert msg["From"] == "Derham <team@example.dz>" and msg["To"] == "new@acme.dz" and msg["Subject"] == "Welcome"
    assert msg["Message-ID"].endswith("@example.dz>")
    assert msg["Date"]  # filters score mail without one as spam
    assert [p.get_content_type() for p in msg.iter_parts()] == ["text/plain", "text/html"]


def test_starttls_and_a_separate_sender(smtp, monkeypatch):
    monkeypatch.setattr(settings, "smtp_security", "starttls")
    monkeypatch.setattr(settings, "smtp_port", 587)
    monkeypatch.setattr(settings, "smtp_from", "noreply@example.dz")
    asyncio.run(mail.send_mail("a@b.dz", "Hi", "text"))
    assert smtp.calls[:2] == [("connect", "mail.example.dz", 587, False), ("starttls",)]
    assert smtp.sent[0]["From"] == "Derham <noreply@example.dz>"


def test_a_refusal_is_a_mail_error(smtp):
    smtp.fail = smtplib.SMTPAuthenticationError(535, b"Incorrect authentication data")
    with pytest.raises(mail.MailError, match="SMTPAuthenticationError"):
        asyncio.run(mail.send_mail("a@b.dz", "Hi", "text"))
    smtp.fail = ConnectionRefusedError("refused")
    with pytest.raises(mail.MailError, match="ConnectionRefusedError"):
        asyncio.run(mail.send_mail("a@b.dz", "Hi", "text"))


def test_images_travel_inside_the_email(smtp):
    asyncio.run(mail.send_mail("a@b.dz", "Hi", "text", '<img src="cid:logo">', images={"logo": b"\x89PNG fake"}))
    [msg] = smtp.sent
    text, html = msg.iter_parts()
    assert html.get_content_type() == "multipart/related"
    page, logo = html.iter_parts()
    assert page.get_content_type() == "text/html" and logo.get_content_type() == "image/png"
    assert logo["Content-ID"] == "<logo>" and logo.get_content() == b"\x89PNG fake"
