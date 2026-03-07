import pytest
from django.utils import timezone
from datetime import timedelta
from apps.authentication.models import EmailPhoneVerification
from apps.authentication.services.auth_service import UserLoginService, save_session, extend_session_end_time
from apps.authentication.services.otp_service import generate_email_otp, verify_email_or_phone_otp, send_password_reset_otp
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
