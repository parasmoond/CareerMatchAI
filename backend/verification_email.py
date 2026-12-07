import os
import smtplib
import ssl
from email.message import EmailMessage


def send_signup_code(recipient: str, code: str) -> None:
    message = EmailMessage()
    message["Subject"] = "Welcome to CareerMatchAI - Verify your email"
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = recipient
    message.set_content(
        f"Your CareerMatchAI signup code is {code}.\n\n"
        "It expires in 10 minutes. Enter it on the CareerMatchAI signup page.\n"
        "If you didn't request this code, you can ignore this email."
    )
    deliver_email(message)


def deliver_email(message: EmailMessage) -> None:
    
    with smtplib.SMTP(
        os.environ["SMTP_HOST"],
        int(os.getenv("SMTP_PORT", "587")),
        timeout=10,
    ) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(os.environ["SMTP_USERNAME"], os.environ["SMTP_PASSWORD"])
        smtp.send_message(message)

def send_password_reset_email(recipient: str, link: str) -> None:
    message = EmailMessage()
    message["Subject"] = "Reset your CareerMatchAI password"
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = recipient
    message.set_content(
        "We received a request to reset your CareerMatchAI password.\n\n"
        f"Choose a new password here:\n{link}\n\n"
        "This link expires in 15 minutes and can be used once.\n"
        "If you didn't request it, you can ignore this email."
    )
    deliver_email(message)