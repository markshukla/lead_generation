from datetime import timedelta
from django.db import models
from django.utils import timezone
from django.contrib.auth.models import AbstractUser, BaseUserManager
from authentication.manager import UserManager
from core.models import BaseModel
from core.enums import LoginMethodTypeChoice, UserRoleChoice
from core.mixins import CustomFileField
from django.db.models import Q

 # NOTE:
    # User represents an internal EMPLOYEE. Recruiter, Admin, etc.

class User(AbstractUser, BaseModel):
    """
    Represents a user in the system.

    Inherits from `AbstractUser` to provide basic user functionality like passwords, permissions, and groups.
    Inherits from `TimestampModel` to automatically track creation and modification times.

    Fields:
        - `email`: The user's email address (unique).
        - `fmno`: The user's FMNO (optional).
        - `person_details`: A foreign key relationship to the `PersonDetails` model, providing additional information about the user.
        - `profile_picture`: A file field for the user's profile picture.

    Settings:
        - `USERNAME_FIELD`: Specifies that the email field is used as the username.
        - `REQUIRED_FIELDS`: An empty list, indicating that no additional fields are required during user creation beyond the email and password.
        - `objects`: Uses the custom `UserManager` for user management.

    Meta:
        - `db_table`: Specifies the database table name for the User model.
    """
    username = None
    email = models.EmailField(max_length=50,null=True, blank=True, unique=True)

    role = models.CharField(
        max_length=20,
        choices=UserRoleChoice.choices,
        default=UserRoleChoice.RECRUITER,
    )

    phone = models.CharField(max_length=15, null=True, blank=True)
    gender = models.CharField(max_length=10, blank=True, null=True)
    address = models.TextField(blank=True, null=True)
    department = models.CharField(max_length=50, blank=True, null=True)
    status = models.CharField(max_length=20, default="active")
    document_id = models.IntegerField(blank=True, null=True)
    referred_through = models.CharField(max_length=100, blank=True, null=True)

    profile_picture = CustomFileField(null=True, blank=True, upload_to="profile/profile_pic/")
    cover_picture = CustomFileField(null=True, blank=True, upload_to="profile/cover_pic/")
    designation = models.CharField(max_length=100, null=True, blank=True)
    links = models.JSONField(null=True, blank=True)

    
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()
    all_objects = BaseUserManager()

    class Meta:
        db_table = "User"
        constraints = [
            models.UniqueConstraint(
                fields=["email"],
                condition=Q(is_active=True, email__isnull=False),
                name="uniq_active_user_email",
            ),
            models.UniqueConstraint(
                fields=["phone"],
                condition=Q(is_active=True, phone__isnull=False),
                name="uniq_active_user_phone",
            ),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError
        super().clean()
        if not self.email and not self.phone:
            raise ValidationError("User must have either email or phone number")

    def save(self, *args, **kwargs):
        if self.email == "":
            self.email = None
        if self.phone == "":
            self.phone = None
        self.full_clean()
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.username or self.email or self.phone or "Anonymous User"


def get_otp_expiry():
    return timezone.now() + timedelta(minutes=5)


class EmailPhoneVerification(models.Model):
    email = models.EmailField(unique=True, null=True, blank=True)
    phone = models.CharField(max_length=15, unique=True, null=True, blank=True)
    otp = models.CharField(max_length=6)
    otp_expiry = models.DateTimeField(default=get_otp_expiry)
    is_verified = models.BooleanField(default=False)
    temp_token = models.CharField(max_length=100, null=True, blank=True)
    temp_token_expiry = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "EmailPhoneVerification"

    def is_otp_valid(self, otp):
        return self.otp == otp and self.otp_expiry > timezone.now()

    def is_temp_token_valid(self, token):
        return self.temp_token == token and self.temp_token_expiry > timezone.now()


class Session(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="user_sessions")

    start_time = models.DateTimeField(auto_now_add=True, null=True)
    end_time = models.DateTimeField(null=True, blank=True)

    remote_address = models.CharField(max_length=100, null=True, blank=True, default=None)
    login_method_id = models.SmallIntegerField(
        db_column="login_method",
        choices=LoginMethodTypeChoice.choices,
        default=LoginMethodTypeChoice.REGULAR,
    )

    browser_info = models.CharField(max_length=100, null=True, blank=True, default=None)
    ip_address = models.GenericIPAddressField(null=True, blank=True)  # validated
    os_info = models.CharField(max_length=100, null=True, blank=True, default=None)
    timezone = models.CharField(max_length=100, null=True, blank=True, default=None)
    location = models.JSONField(null=True, blank=True, default=None)
    device_id = models.CharField(max_length=250, null=True, blank=True, default=None)

    class Meta:
        db_table = "Session"

    @property
    def login_method(self) -> str:
        return self.get_login_method_id_display()

    def save(self, *args, **kwargs):
        if self.end_time is None and self.start_time is not None:
            self.end_time = self.start_time + timedelta(hours=1)
        super().save(*args, **kwargs)
