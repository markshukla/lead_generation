import os
import random
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from django.utils import timezone
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from authentication.models import EmailPhoneVerification, Session, User
from core.mail import send_mail_func
from core.sms import send_sms_func
from core.validations import CustomValidationError


BASE_DIR = settings.BASE_DIR


# =====================================================
# LOGIN / TOKEN
# =====================================================
class UserLoginService:
    token_class = RefreshToken

    def __init__(self, user: User):
        self.user = user

    def get_user_data(self):
        return {
            "id": self.user.id,
            "first_name": self.user.first_name,
            "last_name": self.user.last_name,
            "email": self.user.email,
            "phone": self.user.phone,
        }

    def get_token_data(self):
        refresh = self.token_class.for_user(self.user)
        return {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
        }

    def authenticate(self):
        data = {**self.get_token_data(), "user": self.get_user_data()}
        if api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, self.user)
        return data


# =====================================================
# SESSION MANAGEMENT
# =====================================================
@transaction.atomic
def save_session(request, user: User, login_method: int = 1):
    return Session.objects.create(
        user=user,
        start_time=timezone.now(),
        remote_address=request.META.get("REMOTE_ADDR"),
        login_method_id=login_method,
        browser_info=request.data.get("browserInfo"),
        ip_address=request.data.get("ipAddress"),
        os_info=request.data.get("osInfo"),
        timezone=request.data.get("timezone"),
        location=request.data.get("location"),
        device_id=request.data.get("deviceId"),
    )


@transaction.atomic
def extend_session_end_time(user_id: int, hours: int = 1):
    session = Session.objects.filter(user_id=user_id).order_by("-start_time").first()
    if session:
        session.end_time = timezone.now() + timedelta(hours=hours)
        session.save(update_fields=["end_time"])

# =====================================================
# OTP GENERATION & VERIFICATION
# =====================================================


@transaction.atomic
def generate_email_otp(email: str):
    otp = str(random.randint(100000, 999999))
    expiry = timezone.now() + timedelta(minutes=10)

    EmailPhoneVerification.objects.update_or_create(
        email=email,
        defaults={
            "otp": otp,
            "otp_expiry": expiry,
            "is_verified": False,
        },
    )

    template = os.path.join(BASE_DIR, "core", "templates", "otp.html")
    send_mail_func(to=[email], subject="Your OTP", template=template, otp=otp)
    return {"message": "OTP sent successfully."}


@transaction.atomic
def generate_phone_otp(phone: str):
    otp = str(random.randint(100000, 999999))
    expiry = timezone.now() + timedelta(minutes=10)

    EmailPhoneVerification.objects.update_or_create(
        phone=phone,
        defaults={
            "otp": otp,
            "otp_expiry": expiry,
            "is_verified": False,
        },
    )

    send_sms_func(phone_number=phone, body=f"Your OTP is {otp}")
    return {"message": "OTP sent successfully."}


@transaction.atomic
def verify_email_or_phone_otp(*, otp: str, email: str = None, phone: str = None):
    if not email and not phone:
        raise CustomValidationError({"message": "Email or phone must be provided."})

    try:
        verification = EmailPhoneVerification.objects.get(
            **({"email": email} if email else {"phone": phone})
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid OTP."})

    if not verification.is_otp_valid(otp):
        raise CustomValidationError({"message": "Invalid or expired OTP."})

    verification.is_verified = True

    verification.temp_token = secrets.token_urlsafe(32)
    verification.temp_token_expiry = timezone.now() + timedelta(minutes=10)

    verification.save(update_fields=[
        "is_verified",
        "temp_token",
        "temp_token_expiry",
    ])

    return {"message": "OTP verified successfully.", "token": verification.temp_token}


# =====================================================
# REGISTRATION
# =====================================================
@transaction.atomic
def validate_and_register_user(validated_data: dict, token: str):
    email = validated_data.get("email")
    phone = validated_data.get("phone")

    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})

    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
            **({"email": email} if email else {"phone": phone}),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if not verification.is_verified:
        raise CustomValidationError({"message": "OTP not verified."})

    verification.temp_token = None
    verification.temp_token_expiry = None
    verification.save(update_fields=["temp_token", "temp_token_expiry"])

    return {"message": "Verification successful."}


# =====================================================
# PASSWORD RESET
# =====================================================
@transaction.atomic
def send_password_reset_otp(email: str = None, phone: str = None):
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})
    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    otp = str(random.randint(100000, 999999))
    expiry = timezone.now() + timedelta(minutes=5)

    EmailPhoneVerification.objects.update_or_create(
        email=email,
        phone=phone,
        defaults={"otp": otp, "otp_expiry": expiry, "is_verified": False},
    )

    if email:
        template = os.path.join(BASE_DIR, "core", "templates", "otp.html")
        send_mail_func(to=[email], subject="Password Reset OTP", template=template, otp=otp)
    else:
        send_sms_func(phone_number=phone, body=f"Your password reset OTP is {otp}")

    return {"message": "OTP sent successfully."}


@transaction.atomic
def reset_password(*, token: str, new_password: str, email: str = None, phone: str = None):
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})
    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    try:
        EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
            **({"email": email} if email else {"phone": phone}),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    try:
        user = User.objects.get(**({"email": email} if email else {"phone": phone}))
    except User.DoesNotExist:
        raise CustomValidationError({"message": "User not found."})

    user.set_password(new_password)
    user.save(update_fields=["password"])

    EmailPhoneVerification.objects.filter(temp_token=token).delete()
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(end_time=timezone.now())

    return {"message": "Password reset successfully."}


# =====================================================
# PROFILE UPDATES 
# =====================================================
@transaction.atomic
def update_email_with_token(user: User, token: str, new_email: str):
    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if verification.email != new_email:
        raise CustomValidationError({"message": "Token does not match provided email."})

    if User.objects.filter(email=new_email).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Email already in use."})

    user.email = new_email
    user.save(update_fields=["email"])
    verification.delete()

    return {"message": "Email updated successfully.", "email": user.email}


@transaction.atomic
def update_phone_with_token(user: User, token: str, new_phone: str):
    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if verification.phone != new_phone:
        raise CustomValidationError({"message": "Token does not match provided phone."})

    if User.objects.filter(phone=new_phone).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Phone already in use."})

    user.phone = new_phone
    user.save(update_fields=["phone"])
    verification.delete()

    return {"message": "Phone updated successfully.", "phone": user.phone}


@transaction.atomic
def update_user_password(user: User, new_password: str):
    user.set_password(new_password)
    user.save(update_fields=["password"])
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(end_time=timezone.now())
    return {"message": "Password updated successfully."}


# =====================================================
# ACCOUNT DELETION (SOFT)
# =====================================================
@transaction.atomic
def delete_user_account(user: User):
    user.is_active = False
    user.email = f"deleted_{user.id}_{user.email}"
    user.phone = None
    user.first_name = "Deleted"
    user.last_name = "User"
    user.save()

    Session.objects.filter(user=user).update(end_time=timezone.now())
    return {"message": "Account deleted successfully."}
