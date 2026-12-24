import json
import os
import smtplib
import ssl
from email.message import EmailMessage
from http.client import HTTPSConnection, HTTPException


def _message(recipient: str, subject: str) -> EmailMessage:
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = os.environ["EMAIL_FROM" if os.getenv("EMAIL_PROVIDER") == "resend" else "SMTP_FROM"]
    message["To"] = recipient
    return message


def send_signup_code(recipient: str, code: str) -> None:
    message = _message(recipient, "Welcome to CareerMatchAI - Verify your email")
    message.set_content(
        f"Your CareerMatchAI signup code is {code}.\n\n"
        "It expires in 10 minutes. Enter it on the CareerMatchAI signup page.\n"
        "If you didn't request this code, you can ignore this email."
    )
    deliver_email(message)


def _send_resend(message: EmailMessage) -> None:
    body = json.dumps({
        "from": str(message["From"]),
        "to": [str(message["To"])],
        "subject": str(message["Subject"]),
        "text": message.get_content(),
    })
    connection = HTTPSConnection("api.resend.com", timeout=10)
    try:
        connection.request("POST", "/emails", body=body, headers={
            "Authorization": "Bearer " + os.environ["RESEND_API_KEY"],
            "Content-Type": "application/json",
            "User-Agent": "CareerMatchAI/1.0",
        })
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise OSError(f"Email provider returned HTTP {response.status}.")
    except HTTPException as exc:
        raise OSError("Email provider connection failed.") from exc
    finally:
        connection.close()


def deliver_email(message: EmailMessage) -> None:
    provider = os.getenv("EMAIL_PROVIDER", "smtp")
    if provider == "resend":
        return _send_resend(message)
    if provider != "smtp":
        raise ValueError("Unsupported EMAIL_PROVIDER")
    host = os.environ["SMTP_HOST"]
    port = int(os.getenv("SMTP_PORT", "587"))
    context = ssl.create_default_context()
    client = (smtplib.SMTP_SSL(host, port, timeout=10, context=context)
              if port == 465 else smtplib.SMTP(host, port, timeout=10))
    with client as smtp:
        if port != 465:
            smtp.starttls(context=context)
        smtp.login(os.environ["SMTP_USERNAME"], os.environ["SMTP_PASSWORD"])
        smtp.send_message(message)


def send_password_reset_email(recipient: str, link: str) -> None:
    message = _message(recipient, "Reset your CareerMatchAI password")
    message.set_content(
        "We received a request to reset your CareerMatchAI password.\n\n"
        f"Choose a new password here:\n{link}\n\n"
        "This link expires in 15 minutes and can be used once.\n"
        "If you didn't request it, you can ignore this email."
    )
    deliver_email(message)
