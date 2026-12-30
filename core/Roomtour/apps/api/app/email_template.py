"""The look of every email: the dark design of the app, with a button or a code.

Mail apps do not read our CSS file, CSS variables, SVG or a web font. So the styles are on each
element, the layout is a table, and the colours are the dark tokens of globals.css as hex.
"""

from dataclasses import dataclass
from html import escape

CANVAS = "#000000"  # --background
CARD = "#1d1d1f"  # --surface-1
RAISED = "#262628"  # --surface-2
BORDER = "#343436"  # --border on the card
TEXT = "#e5e5e5"  # --foreground
QUIET = "#909093"  # --muted-foreground
PRIMARY, ON_PRIMARY = "#ffffff", "#000000"  # --primary, --primary-foreground

FONT = "'DM Sans','Google Sans',Helvetica,Arial,sans-serif"
MONO = "'Geist Mono',Menlo,Consolas,monospace"
SENDER = "This email was sent by Team Top Table."
LOGO_ID = "logo@twinnest"  # app/mailer.py adds email_logo.png to the email


@dataclass(frozen=True)
class EmailContent:
    """The words of one email. It can have a button with a link, or a code."""

    subject: str
    title: str
    intro: str
    note: str
    button: str = ""
    # Facts in a box above the button, as (label, value).
    details: tuple[tuple[str, str], ...] = ()


def _details(rows: tuple[tuple[str, str], ...]) -> str:
    # Label above value: a long email address then fits on a phone.
    cells = "".join(
        f"""<tr><td style="padding:{8 if number else 16}px 16px {16 if number == len(rows) - 1 else 0}px">
<div style="font:400 12px/16px {FONT};color:{QUIET}">{escape(label)}</div>
<div style="font:500 16px/24px {FONT};color:{TEXT};word-break:break-word">{escape(value)}</div>
</td></tr>"""
        for number, (label, value) in enumerate(rows)
    )
    return f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{RAISED}" style="margin:0 0 24px;border-radius:16px;background:{RAISED}">
{cells}
</table>"""


def _button(label: str, link: str) -> str:
    return f"""<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="{PRIMARY}" style="border-radius:999px;background:{PRIMARY}">
<a href="{escape(link)}" target="_blank" style="display:inline-block;padding:14px 28px;border-radius:999px;font:500 16px/20px {FONT};color:{ON_PRIMARY};text-decoration:none">{escape(label)}</a>
</td></tr></table>"""


def _code(code: str) -> str:
    return f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="{RAISED}" style="padding:20px 12px;border-radius:16px;background:{RAISED};font:500 32px/40px {MONO};letter-spacing:6px;color:{TEXT}">{escape(code)}</td>
</tr></table>"""


def render(content: EmailContent, *, name: str, link: str = "", code: str = "") -> tuple[str, str]:
    """The same email as plain text and as HTML. A person chose the name, so it is escaped."""
    action = f"{content.button}:\n{link}" if link else code
    facts = "\n".join(f"{label}: {value}" for label, value in content.details)
    parts = [f"Hello {name},", content.intro, facts, action, content.note, SENDER]
    text = "\n\n".join(part for part in parts if part) + "\n"

    # The inbox and a locked phone show the first words of an email. The hidden line fills that
    # place, so a code is never in it.
    preview = escape(content.intro) + "&#847;&zwnj;&nbsp;" * 100
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>{escape(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background:{CANVAS}">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:{CANVAS}">
{preview}
</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{CANVAS}" style="background:{CANVAS}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
<tr><td style="padding:0 8px 20px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td><img src="cid:{LOGO_ID}" width="44" height="44" alt="" style="display:block;border:0"></td>
<td style="padding-left:12px;font:500 20px/44px {FONT};letter-spacing:-0.4px;color:{TEXT}">Room Tour 3D</td>
</tr></table>
</td></tr>
<tr><td bgcolor="{CARD}" style="padding:32px 24px;border:1px solid {BORDER};border-radius:24px;background:{CARD}">
<h1 style="margin:0 0 16px;font:500 24px/32px {FONT};letter-spacing:-0.5px;color:{TEXT}">{escape(content.title)}</h1>
<p style="margin:0 0 8px;font:400 16px/24px {FONT};color:{TEXT};word-break:break-word">Hello {escape(name)},</p>
<p style="margin:0 0 24px;font:400 16px/24px {FONT};color:{TEXT}">{escape(content.intro)}</p>
{_details(content.details) if content.details else ""}
{_button(content.button, link) if link else _code(code) if code else ""}
<p style="margin:24px 0 0;font:400 14px/20px {FONT};color:{QUIET}">{escape(content.note)}</p>
</td></tr>
<tr><td align="center" style="padding:20px 8px 0;font:400 12px/16px {FONT};color:{QUIET}">{SENDER}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""
    return text, html
