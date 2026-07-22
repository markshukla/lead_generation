import pytest
from django.db import IntegrityError
from django.core.exceptions import ValidationError
from apps.authentication.models import User
from core.validations import CustomValidationError

@pytest.mark.django_db
class TestUserModel:

    def test_create_user_with_email(self):
        user = User.objects.create_user(email="test@example.com", password="password123")
        assert user.email == "test@example.com"
        assert user.phone is None
        assert user.check_password("password123")
        assert getattr(user, "username", None) is None
        assert str(user) == "test@example.com"

    def test_create_user_with_phone(self):
        user = User.objects.create_user(phone="+911234567890", password="password123")
        assert user.phone == "+911234567890"
        assert not user.email
        assert str(user) == "+911234567890"

    def test_create_superuser(self):
        admin = User.objects.create_superuser(email="admin@example.com", password="StrongPassword1!")
        assert admin.is_superuser is True
        assert admin.is_staff is True
        assert admin.is_active is True

    def test_create_user_without_email_or_phone_fails(self):
        with pytest.raises(CustomValidationError):
            User.objects.create_user(password="password123")

    def test_user_clean_validation_fails_without_identifier(self):
        user = User(password="password123")
        with pytest.raises(ValidationError):
            user.clean()

    def test_email_unique_constraint(self):
        User.objects.create_user(email="unique@example.com", password="pwd")
        with pytest.raises((IntegrityError, ValidationError)):
            User.objects.create_user(email="unique@example.com", password="pwd")

    def test_phone_unique_constraint(self):
        User.objects.create_user(phone="+111222333", password="pwd")
        with pytest.raises((IntegrityError, ValidationError)):
            User.objects.create_user(phone="+111222333", password="pwd")

    def test_save_normalizes_empty_strings_to_null(self):
        user = User.objects.create_user(email="normal@example.com", phone="", password="pwd")
        assert user.phone is None

