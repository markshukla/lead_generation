# accounts/services/user_services.py
import random
import secrets
import os
from datetime import timedelta

from django.utils import timezone
from django.db import transaction
from django.conf import settings
from django.contrib.auth.models import update_last_login
from rest_framework.response import Response
from rest_framework import status
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.settings import api_settings

from authentication.models import User, Session, EmailPhoneVerification
from core.mail import send_mail_func
from core.sms import send_sms_func
from core.validations import CustomValidationError

BASE_DIR = settings.BASE_DIR


class UserLoginService:
    """
    Common user login service for all types of login method.
    """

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
        data = self.get_token_data()
        data["user"] = self.get_user_data()
        if api_settings.UPDATE_LAST_LOGIN:
            update_last_login(None, self.user)
        return data


# ---------------------------
# Session Management
# ---------------------------
@transaction.atomic
def save_session(request, user: User, login_method: int = 1):
    """
    Save session info for a user
    """
    data = {
        "start_time": timezone.now(),
        "remote_address": request.META.get("REMOTE_ADDR"),
        "login_method_id": login_method,
        "browser_info": request.data.get("browserInfo"),
        "ip_address": request.data.get("ipAddress"),
        "os_info": request.data.get("osInfo"),
        "timezone": request.data.get("timezone"),
        "location": request.data.get("location"),
        "device_id": request.data.get("deviceId"),
    }
    session = Session(user=user, **data)
    session.save()
    return session


@transaction.atomic
def extend_session_end_time(user_id: int, hours: int = 1):
    """
    Extend latest session end_time for a user
    """
    latest_session = Session.objects.filter(user_id=user_id).order_by("-start_time").first()
    if latest_session:
        latest_session.end_time = timezone.now() + timedelta(hours=hours)
        latest_session.save()


# ---------------------------
# OTP Generation & Verification
# ---------------------------
@transaction.atomic
def generate_email_otp(email: str):
    otp = str(random.randint(100000, 999999))
    expiry_time = timezone.now() + timedelta(minutes=5)
    obj, _ = EmailPhoneVerification.objects.update_or_create(
        email=email,
        defaults={"otp": otp, "otp_expiry": expiry_time, "is_verified": False},
    )
    template = os.path.join(BASE_DIR, "core", "templates", "otp.html")
    send_mail_func(to=[email], subject="Your OTP", template=template, otp=otp)
    return Response({"message": "OTP sent successfully."})


@transaction.atomic
def generate_phone_otp(phone: str):
    otp = str(random.randint(100000, 999999))
    expiry_time = timezone.now() + timedelta(minutes=5)
    obj, _ = EmailPhoneVerification.objects.update_or_create(
        phone=phone,
        defaults={"otp": otp, "otp_expiry": expiry_time, "is_verified": False},
    )
    send_sms_func(phone_number=phone, body=f"Your OTP is {otp}")
    return Response({"message": "OTP sent successfully."})


@transaction.atomic
def verify_email_or_phone_otp(otp: str, email: str = None, phone: str = None):
    if email:
        try:
            verification = EmailPhoneVerification.objects.get(email=email)
        except EmailPhoneVerification.DoesNotExist:
            raise CustomValidationError({"message": "Invalid OTP."})
    elif phone:
        try:
            verification = EmailPhoneVerification.objects.get(phone=phone)
        except EmailPhoneVerification.DoesNotExist:
            raise CustomValidationError({"message": "Invalid OTP."})
    else:
        raise CustomValidationError({"message": "Email or phone must be provided."})

    if not verification.is_otp_valid(otp):
        raise CustomValidationError({"message": "Invalid or expired OTP."})

    # Mark verified
    verification.is_verified = True
    verification.temp_token = secrets.token_urlsafe(32)
    verification.temp_token_expiry = timezone.now() + timedelta(minutes=10)
    verification.save()

    return Response({"message": "OTP verified successfully.", "token": verification.temp_token})


# ---------------------------
# Password Reset
# ---------------------------
@transaction.atomic
def send_password_reset_otp(email: str = None, phone: str = None):
    otp = str(random.randint(100000, 999999))
    expiry_time = timezone.now() + timedelta(minutes=5)
    obj, _ = EmailPhoneVerification.objects.update_or_create(
        email=email,
        phone=phone,
        defaults={"otp": otp, "otp_expiry": expiry_time, "is_verified": False},
    )
    if email:
        template = os.path.join(BASE_DIR, "core", "templates", "otp.html")
        send_mail_func(to=[email], subject="Password Reset OTP", template=template, otp=otp)
    else:
        send_sms_func(phone_number=phone, body=f"Your password reset OTP is {otp}")
    return Response({"message": "OTP sent successfully."})


@transaction.atomic
def reset_password(token: str, new_password: str, email: str = None, phone: str = None):
    try:
        verification = EmailPhoneVerification.objects.get(
            temp_token=token,
            temp_token_expiry__gte=timezone.now(),
            **({"email": email} if email else {"phone": phone})
        )
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    try:
        user = User.objects.get(**({"email": email} if email else {"phone": phone}))
    except User.DoesNotExist:
        raise CustomValidationError({"message": "User not found."})

    user.set_password(new_password)
    user.save(update_fields=["password"])

    # Invalidate token
    verification.temp_token = None
    verification.temp_token_expiry = None
    verification.save()

    # End all active sessions
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(end_time=timezone.now())

    return Response({"message": "Password reset successfully."})


# ---------------------------
# Profile Updates
# ---------------------------
@transaction.atomic
def update_email_with_token(user: User, token: str, new_email: str):
    try:
        verification = EmailPhoneVerification.objects.get(temp_token=token, temp_token_expiry__gte=timezone.now())
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if not verification.is_temp_token_valid(token):
        raise CustomValidationError({"message": "Invalid token."})

    if User.objects.filter(email=new_email).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Email already in use."})

    user.email = new_email
    user.save()
    verification.delete()

    return Response({"message": "Email updated successfully.", "email": user.email})


@transaction.atomic
def update_phone_with_token(user: User, token: str, new_phone: str):
    try:
        verification = EmailPhoneVerification.objects.get(temp_token=token, temp_token_expiry__gte=timezone.now())
    except EmailPhoneVerification.DoesNotExist:
        raise CustomValidationError({"message": "Invalid or expired token."})

    if not verification.is_temp_token_valid(token):
        raise CustomValidationError({"message": "Invalid token."})

    if User.objects.filter(phone=new_phone).exclude(id=user.id).exists():
        raise CustomValidationError({"message": "Phone already in use."})

    user.phone = new_phone
    user.save()
    verification.delete()

    return Response({"message": "Phone updated successfully.", "phone": user.phone})


@transaction.atomic
def update_user_password(user: User, new_password: str):
    user.set_password(new_password)
    user.save()
    Session.objects.filter(user=user, end_time__gte=timezone.now()).update(end_time=timezone.now())
    return Response({"message": "Password updated successfully."})


# ---------------------------
# Account Deletion (Soft Delete)
# ---------------------------
@transaction.atomic
def delete_user_account(user: User):
    """
    Soft delete user account
    """
    user.is_active = False
    user.email = f"deleted_{user.id}_{user.email}"
    user.phone = None
    user.first_name = "Deleted"
    user.last_name = "User"
    user.save()
    Session.objects.filter(user=user).update(end_time=timezone.now())
    return Response({"message": "Account deleted successfully."})

