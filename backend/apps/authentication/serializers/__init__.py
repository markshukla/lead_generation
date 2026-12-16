from apps.authentication.serializers.auth_serializers import (
    CustomTokenObtainPairSerializer,
    BaseAuthSerializer,
    SSOLoginSerializer,
    GoogleLoginSerializer,
    FacebookLoginSerializer,
    LinkedinLoginSerializer,
    LogoutSerializer,
)
from apps.authentication.serializers.otp_serializers import (
    EmailVerifySerializer,
    PhoneVerifySerializer,
    OTPVerifySerializer,
)
from apps.authentication.serializers.registration_serializers import (
    ConfirmPasswordInMixin,
    UserCreateSerializer,
)
from apps.authentication.serializers.profile_serializers import (
    PersonalInfoSerializer,
    ProfileUpdateSerializer,
    UserSerializer,
    SessionSerializer,
    UpdateNameSerializer,
    UpdateProfilePictureSerializer,
)
from apps.authentication.serializers.password_serializers import (
    PasswordResetSendOTPSerializer,
    PasswordResetVerifyOTPSerializer,
    PasswordResetSerializer,
    UpdatePasswordSerializer,
)
from apps.authentication.serializers.contact_serializers import (
    UpdateContactRequestSerializer,
    UpdateEmailRequestSerializer,
    UpdateContactVerifySerializer,
    UpdateEmailVerifySerializer,
    UpdateContactWithTokenSerializer,
    UpdateProfileWithTokenSerializer,
)
from apps.authentication.serializers.account_serializers import (
    DeleteAccountSerializer,
    DeleteAccountReasonSerializer,
    DeleteAccountPhonePasswordSerializer,
    DeleteAccountEmailGoogleSerializer,
)
from apps.authentication.serializers.sso_serializers import SsoExchangeSerializer

__all__ = [
    # auth
    "CustomTokenObtainPairSerializer",
    "BaseAuthSerializer",
    "SSOLoginSerializer",
    "GoogleLoginSerializer",
    "FacebookLoginSerializer",
    "LinkedinLoginSerializer",
    "LogoutSerializer",
    # otp
    "EmailVerifySerializer",
    "PhoneVerifySerializer",
    "OTPVerifySerializer",
    # registration
    "ConfirmPasswordInMixin",
    "UserCreateSerializer",
    # profile
    "PersonalInfoSerializer",
    "ProfileUpdateSerializer",
    "UserSerializer",
    "SessionSerializer",
    "UpdateNameSerializer",
    "UpdateProfilePictureSerializer",
    # password
    "PasswordResetSendOTPSerializer",
    "PasswordResetVerifyOTPSerializer",
    "PasswordResetSerializer",
    "UpdatePasswordSerializer",
    # contact
    "UpdateContactRequestSerializer",
    "UpdateEmailRequestSerializer",
    "UpdateContactVerifySerializer",
    "UpdateEmailVerifySerializer",
    "UpdateContactWithTokenSerializer",
    "UpdateProfileWithTokenSerializer",
    # account
    "DeleteAccountSerializer",
    "DeleteAccountReasonSerializer",
    "DeleteAccountPhonePasswordSerializer",
    "DeleteAccountEmailGoogleSerializer",
    # sso
    "SsoExchangeSerializer",
]
