
from apps.authentication.views.auth_views import (
    CustomTokenObtainPairView,
    BaseLoginAPIView,
    GoogleLoginAPIView,
    FacebookLoginAPIView,
    LinkedinLoginAPIView,
    CustomLogoutView,
    CustomTokenVerifyView,
    CustomTokenRefreshView,
)
from apps.authentication.views.otp_views import (
    GenerateEmailOTPAPIView,
    GeneratePhoneOTPAPIView,
    VerifyOTPAPIView,
    ResendEmailOTPAPIView,
    ResendPhoneOTPAPIView,
)
from apps.authentication.views.registration_views import (
    UserRegistrationAPIView,
)
from apps.authentication.views.profile_views import (
    ProfileListAPIView,
    RecentActivityListAPIView,
    UpdateNameAPIView,
    UpdateProfilePictureAPIView,
)
from apps.authentication.views.password_views import (
    PasswordResetSendOTPAPIView,
    PasswordResetVerifyOTPAPIView,
    PasswordResetAPIView,
    ResendPasswordResetOTPAPIView,
    UpdatePasswordAPIView,
)
from apps.authentication.views.contact_views import (
    UpdateEmailRequestAPIView,
    UpdateEmailVerifyAPIView,
    UpdateProfileWithTokenAPIView,
)
from apps.authentication.views.account_views import (
    DeleteAccountReasonAPIView,
    DeleteAccountPhonePasswordAPIView,
    DeleteAccountEmailGoogleAPIView,
)
from apps.authentication.views.sso_views import (
    SsoHandoffAPIView,
    SsoExchangeAPIView,
    ServiceUserListAPIView,
)

__all__ = [
    # auth
    "CustomTokenObtainPairView",
    "BaseLoginAPIView",
    "GoogleLoginAPIView",
    "FacebookLoginAPIView",
    "LinkedinLoginAPIView",
    "CustomLogoutView",
    "CustomTokenVerifyView",
    "CustomTokenRefreshView",
    # otp
    "GenerateEmailOTPAPIView",
    "GeneratePhoneOTPAPIView",
    "VerifyOTPAPIView",
    "ResendEmailOTPAPIView",
    "ResendPhoneOTPAPIView",
    # registration
    "UserRegistrationAPIView",
    # profile
    "ProfileListAPIView",
    "RecentActivityListAPIView",
    "UpdateNameAPIView",
    "UpdateProfilePictureAPIView",
    # password
    "PasswordResetSendOTPAPIView",
    "PasswordResetVerifyOTPAPIView",
    "PasswordResetAPIView",
    "ResendPasswordResetOTPAPIView",
    "UpdatePasswordAPIView",
    # contact
    "UpdateEmailRequestAPIView",
    "UpdateEmailVerifyAPIView",
    "UpdateProfileWithTokenAPIView",
    # account
    "DeleteAccountReasonAPIView",
    "DeleteAccountPhonePasswordAPIView",
    "DeleteAccountEmailGoogleAPIView",
    # sso
    "SsoHandoffAPIView",
    "SsoExchangeAPIView",
    "ServiceUserListAPIView",
]
