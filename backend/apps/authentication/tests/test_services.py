import pytest
import tempfile
from django.utils import timezone
from datetime import timedelta
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from apps.authentication.models import EmailPhoneVerification, Session
from apps.authentication.services.profile_service import reset_password, update_email_with_token
from apps.authentication.services.profile_service import update_profile_picture
from apps.authentication.services.auth_service import UserLoginService, save_session, extend_session_end_time
from apps.authentication.services.otp_service import generate_email_otp, validate_and_register_user, verify_email_or_phone_otp
from apps.authentication.tests.factories import UserFactory, SessionFactory
from core.validations import CustomValidationError
from unittest.mock import patch

@pytest.mark.django_db
class TestAuthService:

    def test_user_login_service_authenticate(self):
        user = UserFactory(email="authservice@example.com", password="pwd")
        service = UserLoginService(user)
        data = service.authenticate()

        assert "refresh" in data
        assert "access" in data
        assert "user" in data
        assert data["user"]["email"] == "authservice@example.com"
        assert data["user"]["id"] == user.id

    def test_save_session(self):
        user = UserFactory(email="session@example.com", password="pwd")
        
        class MockRequest:
            META = {"REMOTE_ADDR": "192.168.1.1"}
            data = {"browserInfo": "Chrome", "osInfo": "Mac"}
            
        session = save_session(MockRequest(), user)
        assert session.user == user
        assert session.remote_address == "192.168.1.1"
        assert session.browser_info == "Chrome"
        assert session.os_info == "Mac"

    def test_extend_session_end_time(self):
        user = UserFactory(email="extend@example.com", password="pwd")
        session = SessionFactory(user=user, start_time=timezone.now())
        
        # Extend by 2 hours
        extend_session_end_time(user.id, hours=2)
        session.refresh_from_db()
        
        assert session.end_time is not None
        delta = session.end_time - session.start_time
        assert delta > timedelta(hours=1, minutes=59)

    def test_user_soft_delete_retains_related_session_rows(self):
        user = UserFactory(email="soft-delete-user@example.com", password="pwd")
        session = SessionFactory(user=user)

        user.delete()

        user.refresh_from_db()
        session.refresh_from_db()
        assert user.is_active is False
        assert Session.objects.filter(pk=session.pk).exists()


@pytest.mark.django_db
class TestOTPService:

    @patch("apps.authentication.services.otp_service.send_mail_func")
    def test_generate_email_otp(self, mock_send_mail):
        email = "otp@example.com"
        result = generate_email_otp(email)
        
        assert result["message"] == "OTP sent successfully."
        
        # Verify db record
        record = EmailPhoneVerification.objects.get(email=email)
        assert record.otp is not None
        assert record.is_verified is False
        
        # Verify email was mocked and sent
        mock_send_mail.assert_called_once()
        assert email in mock_send_mail.call_args.kwargs["to"]

    def test_verify_email_otp_success(self):
        email = "verify@example.com"
        record = EmailPhoneVerification.objects.create(
            email=email,
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10)
        )
        
        result = verify_email_or_phone_otp(otp="123456", email=email)
        assert result["message"] == "OTP verified successfully."
        assert "token" in result
        
        record.refresh_from_db()
        assert record.is_verified is True
        assert record.temp_token == result["token"]

    def test_verify_email_otp_invalid(self):
        email = "verify_fail@example.com"
        EmailPhoneVerification.objects.create(
            email=email,
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10)
        )
        
        with pytest.raises(CustomValidationError):
            verify_email_or_phone_otp(otp="999999", email=email)

    @patch("apps.authentication.services.otp_service.send_mail_func")
    def test_generate_email_otp_retains_history_and_invalidates_prior_record(self, mock_send_mail):
        record = EmailPhoneVerification.objects.create(
            email="history@example.com",
            otp="111111",
            otp_expiry=timezone.now() + timedelta(minutes=10),
        )

        generate_email_otp("history@example.com")

        record.refresh_from_db()
        active_records = EmailPhoneVerification.objects.filter(email="history@example.com", is_active=True)
        assert active_records.count() == 1
        assert EmailPhoneVerification.objects.filter(email="history@example.com").count() == 2
        assert record.is_active is False
        assert record.invalidation_reason == "superseded_by_resend"
        mock_send_mail.assert_called_once()

    def test_invalidated_otp_cannot_be_used(self):
        record = EmailPhoneVerification.objects.create(
            email="stale@example.com",
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10),
        )
        record.mark_invalidated(reason="superseded_by_resend")

        with pytest.raises(CustomValidationError):
            verify_email_or_phone_otp(otp="123456", email="stale@example.com")

    def test_validate_and_register_user_retains_consumed_verification_record(self):
        record = EmailPhoneVerification.objects.create(
            email="register@example.com",
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10),
            is_verified=True,
            temp_token="token-123",
            temp_token_expiry=timezone.now() + timedelta(minutes=10),
        )

        result = validate_and_register_user(
            {"email": "register@example.com", "password": "Secret123!", "confirm_password": "Secret123!"},
            "token-123",
        )

        assert result["message"] == "Verification successful."
        record.refresh_from_db()
        assert record.is_active is False
        assert record.consumed_at is not None
        assert record.temp_token is None

    def test_reset_password_retains_verification_record(self):
        user = UserFactory(email="reset-retain@example.com", password="OldPassword123")
        record = EmailPhoneVerification.objects.create(
            email="reset-retain@example.com",
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10),
            is_verified=True,
            temp_token="reset-token",
            temp_token_expiry=timezone.now() + timedelta(minutes=10),
        )

        result = reset_password(
            token="reset-token",
            new_password="NewPassword123!",
            email="reset-retain@example.com",
        )

        assert result["message"] == "Password reset successfully."
        user.refresh_from_db()
        assert user.check_password("NewPassword123!")
        record.refresh_from_db()
        assert record.is_active is False
        assert record.consumed_at is not None

    def test_update_email_with_token_retains_verification_record(self):
        user = UserFactory(email="before-update@example.com", password="pwd")
        record = EmailPhoneVerification.objects.create(
            email="after-update@example.com",
            otp="123456",
            otp_expiry=timezone.now() + timedelta(minutes=10),
            is_verified=True,
            temp_token="update-token",
            temp_token_expiry=timezone.now() + timedelta(minutes=10),
        )

        result = update_email_with_token(
            user,
            token="update-token",
            new_email="after-update@example.com",
        )

        assert result["email"] == "after-update@example.com"
        user.refresh_from_db()
        assert user.email == "after-update@example.com"
        record.refresh_from_db()
        assert record.is_active is False
        assert record.consumed_at is not None


@pytest.mark.django_db
@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="auth-profile-picture-test-media-"),
)
class TestProfilePictureRetention:
    def test_replace_profile_picture_retains_old_file_and_skips_storage_delete(self):
        user = UserFactory(email="profile-picture@example.com", password="pwd")
        user.profile_picture.save("before.png", ContentFile(b"before"), save=True)
        old_path = user.profile_picture.name
        storage = user.profile_picture.storage

        with patch.object(storage, "delete") as delete:
            update_profile_picture(
                user=user,
                profile_picture=SimpleUploadedFile("after.png", b"after", content_type="image/png"),
            )

        user.refresh_from_db()
        assert user.profile_picture.name != old_path
        assert storage.exists(old_path)
        assert storage.exists(user.profile_picture.name)
        delete.assert_not_called()

    def test_clear_profile_picture_retains_old_file_and_skips_storage_delete(self):
        user = UserFactory(email="profile-picture-clear@example.com", password="pwd")
        user.profile_picture.save("before.png", ContentFile(b"before"), save=True)
        old_path = user.profile_picture.name
        storage = user.profile_picture.storage

        with patch.object(storage, "delete") as delete:
            update_profile_picture(user=user, profile_picture=None)

        user.refresh_from_db()
        assert not user.profile_picture
        assert storage.exists(old_path)
        delete.assert_not_called()
