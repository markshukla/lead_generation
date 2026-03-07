import logging

from django.conf import settings
from django.core.mail import send_mail
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.authentication.models import User
from core.mail import send_mail_func

logger = logging.getLogger(__name__)


@receiver(post_save, sender=User)
def send_welcome_email(sender, instance, created, **kwargs):
    """
    Send a welcome email when a new User is created.

    Tries the HTML template first; falls back to plain-text on failure.
    Silently skips users registered with phone-only (no email).
    """
    if not created:
        return

    if not instance.email:
        logger.info("User %s created without email — skipping welcome email.", instance.id)
        return

    subject      = "Welcome to Our Platform"
    display_name = instance.first_name or instance.email.split("@")[0]

    try:
        send_mail_func(
            to=[instance.email],
            subject=subject,
            template="emails/welcome.html",
            user=instance,
            name=display_name,
            email=instance.email,
        )
        logger.info("Welcome email sent to %s", instance.email)

    except Exception as primary_exc:
        logger.error(
            "Failed to send HTML welcome email to %s: %s",
            instance.email,
            primary_exc,
        )

        fallback_message = (
            f"Hi {display_name},\n\n"
            "Welcome! We are excited to have you on board.\n\n"
            "Your account has been successfully created.\n\n"
            "Best regards,\n"
            "The Team"
        )

        try:
            send_mail(
                subject=subject,
                message=fallback_message,
                from_email=settings.EMAIL_HOST_USER,
                recipient_list=[instance.email],
                fail_silently=False,
            )
            logger.info("Fallback welcome email sent to %s", instance.email)
        except Exception as fallback_exc:
            logger.critical(
                "Could not send any welcome email to %s: %s",
                instance.email,
                fallback_exc,
            )
