import logging
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.core.mail import send_mail
from django.conf import settings
from authentication.models import User
from core.mail import send_mail_func

logger = logging.getLogger(__name__)

@receiver(post_save, sender=User)
def send_welcome_email(sender, instance, created, **kwargs):
    """
    Sends a welcome email when a new user is created.
    
    1. Checks if user has an email.
    2. Tries to send a fancy HTML email using core.mail.send_mail_func.
    3. If the template fails or any error occurs, falls back to a plain text email.
    """
    # 1. Only run on creation
    if not created:
        return

    # 2. Check if email exists (User might have registered with phone only)
    if not instance.email:
        logger.info(f"User {instance.id} created without email. Skipping welcome email.")
        return

    subject = "Welcome to Our Platform"
    # Context for the HTML template
    context = {
        "user": instance,
        "name": instance.first_name or instance.email.split('@')[0],
        "email": instance.email
    }

    try:
        # 3. Try sending the HTML email
        send_mail_func(
            to=[instance.email],
            subject=subject,
            template="emails/welcome.html", # Ensure this path exists
            **context
        )
        logger.info(f"HTML welcome email sent to {instance.email}")

    except Exception as e:
        # 4. Fallback: Send a fixed plain text message if the above fails
        logger.error(f"Failed to send HTML welcome email to {instance.email}. Error: {e}")
        logger.info("Attempting to send fallback plain text email.")

        fallback_message = (
            f"Hi {context['name']},\n\n"
            "Welcome to our Buildmycv! We are excited to have you on board.\n\n"
            "Your account has been successfully created.\n\n"
            "Best regards,\n"
            "The BuildmycvTeam"
        )

        try:
            send_mail(
                subject=subject,
                message=fallback_message,
                from_email=settings.EMAIL_HOST_USER,
                recipient_list=[instance.email],
                fail_silently=False,
            )
            logger.info(f"Fallback text email sent to {instance.email}")
        except Exception as fallback_error:
            logger.critical(f"Could not send welcome email (HTML or Text) to {instance.email}. Error: {fallback_error}")
