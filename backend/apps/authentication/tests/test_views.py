import pytest
from unittest.mock import patch
from rest_framework.test import APIClient
from rest_framework import status
from django.urls import reverse
from apps.authentication.models import Session
from apps.authentication.tests.factories import UserFactory
from django.utils import timezone
from datetime import timedelta

@pytest.mark.django_db
class TestAuthAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.user = UserFactory(email="apiuser@example.com", password="securepassword")
        self.login_url = reverse("auth-login")  # Assuming router name is auth-login
        self.logout_url = reverse("auth-logout")

    def test_login_success(self):
        response = self.client.post(self.login_url, {"email": "apiuser@example.com", "password": "securepassword"})
        assert response.status_code == status.HTTP_200_OK
        payload = response.data["data"]
        assert response.data["success"] is True
        assert "access" in payload
        assert "refresh" in payload
        assert "user" in payload

    def test_login_invalid_password(self):
        response = self.client.post(self.login_url, {"email": "apiuser@example.com", "password": "wrongpassword"})
        assert response.status_code == status.HTTP_400_BAD_REQUEST

    def test_logout_success(self):
        # Create an active session and authenticate client
        Session.objects.create(
            user=self.user,
            start_time=timezone.now(),
            end_time=timezone.now() + timedelta(hours=1)
        )
        refresh = self.client.post(
            self.login_url,
            {"email": "apiuser@example.com", "password": "securepassword"},
        ).data["data"]["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh}")

        response = self.client.post(self.logout_url)
        assert response.status_code == status.HTTP_200_OK
        assert response.data["data"]["message"] == "Logged out successfully."
        
        # Verify session was terminated
        session = Session.objects.filter(user=self.user).last()
        assert session.end_time <= timezone.now()


@pytest.mark.django_db
class TestProfileAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.user = UserFactory()
        self.client.force_authenticate(user=self.user)
        self.profile_url = reverse("profile") 
        self.name_url = reverse("profile-update-name")

    def test_get_profile(self):
        response = self.client.get(self.profile_url)
        assert response.status_code == status.HTTP_200_OK
        payload = response.data["data"]
        assert payload["email"] == self.user.email
        assert payload["first_name"] == self.user.first_name

    def test_update_profile_details(self):
        payload = {"designation": "Senior Engineer", "first_name": "UpdatedName"}
        response = self.client.patch(self.profile_url, payload)
        
        assert response.status_code == status.HTTP_200_OK
        self.user.refresh_from_db()
        assert self.user.designation == "Senior Engineer"
        assert self.user.first_name == "UpdatedName"

    def test_update_name_explicit_endpoint(self):
        payload = {"first_name": "NewFirst", "last_name": "NewLast"}
        response = self.client.patch(self.name_url, payload)
        
        assert response.status_code == status.HTTP_200_OK
        assert response.data["data"]["message"] == "Name updated successfully."
        self.user.refresh_from_db()
        assert self.user.first_name == "NewFirst"
        assert self.user.last_name == "NewLast"


@pytest.mark.django_db
class TestPasswordResetAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.user = UserFactory(email="reset@example.com", phone="+15555559999")
        self.send_otp_url = reverse("password-reset-send-otp")
        self.verify_otp_url = reverse("password-reset-verify-otp")
        self.reset_url = reverse("password-reset")

    @patch("apps.authentication.services.otp_service.send_mail_func")
    def test_full_password_reset_flow(self, mock_send_mail):
        # Step 1: Request OTP
        response = self.client.post(self.send_otp_url, {"email": "reset@example.com"})
        assert response.status_code == status.HTTP_200_OK
        assert response.data["data"]["message"] == "OTP sent successfully."

        # Grab the OTP from DB 
        from apps.authentication.models import EmailPhoneVerification
        record = EmailPhoneVerification.objects.get(email="reset@example.com")
        
        # Step 2: Verify OTP
        response = self.client.post(self.verify_otp_url, {"email": "reset@example.com", "otp": record.otp})
        assert response.status_code == status.HTTP_200_OK
        assert "token" in response.data["data"]
        temp_token = response.data["data"]["token"]

        # Step 3: Reset Password
        payload = {
            "email": "reset@example.com",
            "token": temp_token,
            "password": "NewSecurePassword123!",
            "confirm_password": "NewSecurePassword123!"
        }
        response = self.client.post(self.reset_url, payload)
        assert response.status_code == status.HTTP_200_OK
        
        # Verify it actually changed
        self.user.refresh_from_db()
        assert self.user.check_password("NewSecurePassword123!")
        record.refresh_from_db()
        assert record.is_active is False
        assert record.consumed_at is not None


@pytest.mark.django_db
class TestRegistrationAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.register_url = reverse("register")

    def test_registration_with_valid_token(self):
        # Create a pre-verified OTP token
        from apps.authentication.models import EmailPhoneVerification
        from django.utils import timezone
        from datetime import timedelta
        import uuid
        
        temp_token = str(uuid.uuid4())
        EmailPhoneVerification.objects.create(
            email="newuser@example.com",
            otp="123456",
            temp_token=temp_token,
            is_verified=True,
            otp_expiry=timezone.now() + timedelta(minutes=10),
            temp_token_expiry=timezone.now() + timedelta(minutes=10)
        )

        payload = {
            "first_name": "New",
            "last_name": "User",
            "email": "newuser@example.com",
            "password": "SecurePassword123!",
            "confirm_password": "SecurePassword123!",
            "token": temp_token
        }
        
        response = self.client.post(self.register_url, payload)
        assert response.status_code == status.HTTP_201_CREATED, response.data
        
        from apps.authentication.models import User
        assert User.objects.filter(email="newuser@example.com").exists()
        verification = EmailPhoneVerification.objects.get(email="newuser@example.com", temp_token=temp_token)
        assert verification.is_active is False
        assert verification.consumed_at is not None


@pytest.mark.django_db
class TestSSOLoginViews:
    def setup_method(self):
        self.client = APIClient()
    
    @patch("apps.authentication.serializers.auth_serializers.google_id_token.verify_oauth2_token")
    def test_google_login_success(self, mock_verify):
        from django.conf import settings
        mock_verify.return_value = {
            "email": "googleuser@example.com", 
            "aud": settings.GOOGLE_CLIENT_ID_WEB, 
            "email_verified": True
        }
        url = reverse("auth-login-google")
        response = self.client.post(url, {"platform": "web", "access_token": "fake_token"})
        assert response.status_code == status.HTTP_200_OK, response.data
        assert "access" in response.data["data"]

    @patch("apps.authentication.serializers.auth_serializers.google_id_token.verify_oauth2_token")
    def test_google_login_invalid_token(self, mock_verify):
        mock_verify.side_effect = Exception("Invalid token")
        url = reverse("auth-login-google")
        response = self.client.post(url, {"platform": "web", "access_token": "bad_token"})
        assert response.status_code == status.HTTP_400_BAD_REQUEST

    @patch("apps.authentication.serializers.auth_serializers.http_requests.get")
    def test_facebook_login_invalid_token(self, mock_get):
        # Mocking the debug token response
        mock_response = patch("requests.Response").start()
        mock_response.json.return_value = {"error": "Invalid token"}
        mock_get.return_value = mock_response

        url = reverse("auth-login-facebook")
        response = self.client.post(url, {"access_token": "bad_token"})
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        patch.stopall()

    @patch("apps.authentication.serializers.auth_serializers.http_requests.post")
    def test_linkedin_login_invalid_token(self, mock_post):
        mock_response = patch("requests.Response").start()
        mock_response.json.return_value = {"active": False}
        mock_post.return_value = mock_response

        url = reverse("auth-login-linkedin")
        response = self.client.post(url, {"access_token": "bad_token"})
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        patch.stopall()


@pytest.mark.django_db
class TestContactAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.user = UserFactory(email="olduser@example.com")
        self.client.force_authenticate(user=self.user)
        self.send_otp_url = reverse("profile-contact-send-otp")
        self.verify_otp_url = reverse("profile-contact-verify")
        self.update_url = reverse("profile-contact-update")

    @patch("apps.authentication.services.otp_service.send_mail_func")
    def test_full_contact_update_flow(self, mock_send_mail):
        # Step 1: Send OTP
        response = self.client.post(self.send_otp_url, {"email": "newemail007@example.com"})
        assert response.status_code == status.HTTP_200_OK
        
        from apps.authentication.models import EmailPhoneVerification
        record = EmailPhoneVerification.objects.get(email="newemail007@example.com")

        # Step 2: Verify OTP
        response = self.client.post(self.verify_otp_url, {
            "email": "newemail007@example.com",
            "otp": record.otp
        })
        assert response.status_code == status.HTTP_200_OK
        temp_token = response.data["data"]["token"]

        # Step 3: Update Contact
        response = self.client.post(self.update_url, {
            "email": "newemail007@example.com",
            "token": temp_token
        })
        assert response.status_code == status.HTTP_200_OK

        self.user.refresh_from_db()
        assert self.user.email == "newemail007@example.com"
        record.refresh_from_db()
        assert record.is_active is False
        assert record.consumed_at is not None

@pytest.mark.django_db
class TestAccountDeleteAPIViews:
    def setup_method(self):
        self.client = APIClient()
        self.user = UserFactory(email="delete_me@example.com", password="securepassword", phone="+19998887777")
        self.client.force_authenticate(user=self.user)

    def test_delete_account_reason(self):
        url = reverse("account-delete-reason")
        response = self.client.post(url, {
            "reason": "privacy_concerns",
            "additional_feedback": "Too much email"
        })
        assert response.status_code == status.HTTP_200_OK

    def test_delete_account_phone_password(self):
        url = reverse("account-delete-phone-password")
        response = self.client.post(url, {
            "phone": "+19998887777",
            "current_password": "securepassword"
        })
        # Should succeed and mark user inactive
        assert response.status_code == status.HTTP_200_OK
        self.user.refresh_from_db()
        assert self.user.is_active is False

    @patch("apps.authentication.serializers.account_serializers.services.delete_account_with_email_google")
    def test_delete_account_email_google(self, mock_delete):
        mock_delete.return_value = {"message": "Account successfully disabled."}
        url = reverse("account-delete-email-google")
        response = self.client.post(url, {
            "verification_method": "email_password",
            "email": "delete_me@example.com",
            "current_password": "securepassword"
        })
        assert response.status_code == status.HTTP_200_OK

