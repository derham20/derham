"""The emails a team invite sends: one to each person invited, sent after the response (a mail problem never
fails the invite; it is logged)."""

import logging
from html import escape
from pathlib import Path
from urllib.parse import urlencode

from app.api.dependencies import OrgUser
from app.core.config import settings
from app.core.mail import MailError, send_mail
from app.modules.organizations.schemas import InviteResult

log = logging.getLogger(__name__)

ROLES = {"owner": "an owner", "legal": "a legal reviewer", "member": "a member"}
ABOUT = ("Derham checks your contracts against your policies and Algerian law, and keeps reviews, comments and "
         "approvals in one place.")

# The web app's logo (apps/client/public/logo.svg as a PNG at 4x: mail clients don't show SVG), carried in the email.
LOGO = (Path(__file__).parents[2] / "assets" / "logo.png").read_bytes()

# The web app's theme (apps/client/src/styles.css), as hex: mail clients don't know oklch().
BG, CARD, TEXT, MUTED, BORDER = "#eff2f9", "#ffffff", "#09090b", "#827a68", "#eeeef1"
# Dark ink on the orange: white on it is 2.11:1 (apps/client/DESIGN.md, the orange rule).
PRIMARY, ON_PRIMARY = "#ff9500", TEXT
# Its fonts: Apple Mail and iOS load them; Gmail and Outlook fall back to the system font.
SANS = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
TITLE = "'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=DM+Sans:wght@600;700&display=swap"


def invite_email(result: InviteResult, inviter: OrgUser, role: str) -> tuple[str, str, str]:
    """(subject, text, html) for one invite result: "invited" (no account yet) or "added" (already has one)."""
    who = inviter.full_name or inviter.email
    org = inviter.org_name
    as_role = ROLES.get(role, role)
    app = settings.app_url.rstrip("/")
    if result.status == "invited":
        subject = f"{who} invited you to {org} on Derham"
        title = f"Join {org} on Derham"
        lead = f"{who} ({inviter.email}), owner of {org}, invited you to join {org} on Derham as {as_role}."
        action = f"Create your account with this email address ({result.email}) to join."
        link, button = f"{app}/register?{urlencode({'email': result.email, 'invite': 1})}", "Create your account"
    else:
        subject = f"{who} added you to {org} on Derham"
        title = f"You're now in {org}"
        lead = f"{who} ({inviter.email}), owner of {org}, added you to {org} on Derham as {as_role}."
        action = "Sign in to see the organisation's contracts."
        link, button = f"{app}/login?{urlencode({'email': result.email})}", "Sign in"
    footer = "If you weren't expecting this, you can ignore this email."
    text = f"Hello,\n\n{lead}\n\n{ABOUT}\n\n{action}\n{link}\n\n{footer}\n"
    initial = escape((who.strip()[:1] or "?").upper())
    html = f"""<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="{FONTS}" rel="stylesheet"><title>{escape(subject)}</title></head>
<body style="margin:0;padding:0;background:{BG};font-family:{SANS};color:{TEXT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{BG}"><tr>
<td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
    <tr><td style="padding:0 4px 20px"><img src="cid:logo" width="131" height="38" alt="Derham"
      style="display:block;border:0"></td></tr>
    <tr><td style="background:{CARD};border:1px solid {BORDER};border-radius:18px;padding:32px">
      <h1 style="margin:0 0 20px;font-family:{TITLE};font-size:22px;line-height:1.3;font-weight:700;color:{TEXT}">
        {escape(title)}</h1>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr>
        <td style="width:40px;height:40px;border-radius:999px;background:{PRIMARY};color:{ON_PRIMARY};
          font-family:{TITLE};font-weight:700;font-size:16px;text-align:center;vertical-align:middle">{initial}</td>
        <td style="padding-left:12px;font-size:14px;line-height:1.4">
          <div style="font-weight:600;color:{TEXT}">{escape(who)}</div>
          <div style="color:{MUTED}">Owner · {escape(org)}</div></td>
      </tr></table>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">{escape(lead)}</p>
      <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:{MUTED}">{escape(ABOUT)}</p>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.6">{escape(action)}</p>
      <a href="{escape(link)}" style="display:inline-block;background:{PRIMARY};color:{ON_PRIMARY};
        text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:999px">{button}</a>
      <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:{MUTED}">Or open this link: <a href="{escape(link)}"
        style="color:{MUTED}">{escape(link)}</a></p>
    </td></tr>
    <tr><td style="padding:20px 4px 0;font-size:12px;line-height:1.5;color:{MUTED}">{escape(footer)}</td></tr>
  </table>
</td></tr></table>
</body></html>
"""
    return subject, text, html


async def send_invite_emails(inviter: OrgUser, role: str, results: list[InviteResult]) -> None:
    for result in results:
        if result.status not in ("invited", "added"):
            continue  # already a member or already invited: nothing new to say
        subject, text, html = invite_email(result, inviter, role)
        try:
            await send_mail(result.email, subject, text, html, images={"logo": LOGO})
        except MailError as exc:
            log.warning("Invite email to %s not sent: %s", result.email, exc)
