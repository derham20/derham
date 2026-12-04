"""The emails a team invite sends: one to each person invited, sent after the response (a mail problem never
fails the invite; it is logged)."""

import logging
from html import escape

from app.api.dependencies import OrgUser
from app.core.config import settings
from app.core.mail import MailError, send_mail
from app.modules.organizations.schemas import InviteResult

log = logging.getLogger(__name__)

ROLES = {"owner": "an owner", "legal": "a legal reviewer", "member": "a member"}
ABOUT = ("Derham checks your contracts against your policies and Algerian law, and keeps reviews, comments and "
         "approvals in one place.")


def invite_email(result: InviteResult, inviter: OrgUser, role: str) -> tuple[str, str, str]:
    """(subject, text, html) for one invite result: "invited" (no account yet) or "added" (already has one)."""
    who = inviter.full_name or inviter.email
    org = inviter.org_name
    as_role = ROLES.get(role, role)
    app = settings.app_url.rstrip("/")
    if result.status == "invited":
        subject = f"{who} invited you to {org} on Derham"
        lead = f"{who} ({inviter.email}) invited you to join {org} on Derham as {as_role}."
        action = f"Create your account with this email address ({result.email}) to join."
        link, button = f"{app}/register", "Create your account"
    else:
        subject = f"{who} added you to {org} on Derham"
        lead = f"{who} ({inviter.email}) added you to {org} on Derham as {as_role}."
        action = "Sign in to see the organisation's contracts."
        link, button = f"{app}/login", "Sign in"
    footer = "If you weren't expecting this, you can ignore this email."
    text = f"Hello,\n\n{lead}\n\n{ABOUT}\n\n{action}\n{link}\n\n{footer}\n"
    html = f"""<!doctype html>
<html><body style="margin:0;padding:24px;background:#f5f5f4;font-family:Inter,Arial,sans-serif;color:#1c1917">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px">
    <p style="margin:0 0 16px;font-size:18px;font-weight:700">Derham</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.5">{escape(lead)}</p>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.5;color:#57534e">{escape(ABOUT)}</p>
    <p style="margin:0 0 8px;font-size:14px">{escape(action)}</p>
    <p style="margin:0 0 24px"><a href="{escape(link)}" style="display:inline-block;background:#ff9500;color:#1c1917;
      text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:999px">{button}</a></p>
    <p style="margin:0;font-size:12px;color:#78716c">{escape(footer)}</p>
  </div>
</body></html>
"""
    return subject, text, html


async def send_invite_emails(inviter: OrgUser, role: str, results: list[InviteResult]) -> None:
    for result in results:
        if result.status not in ("invited", "added"):
            continue  # already a member or already invited: nothing new to say
        subject, text, html = invite_email(result, inviter, role)
        try:
            await send_mail(result.email, subject, text, html)
        except MailError as exc:
            log.warning("Invite email to %s not sent: %s", result.email, exc)
