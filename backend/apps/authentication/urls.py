from django.urls import path
from apps.authentication import views

urlpatterns = [
    # Auth (JWT)
    path("login/", views.CustomTokenObtainPairView.as_view(), name="auth-login"),
    path("token/verify/", views.CustomTokenVerifyView.as_view(), name="auth-token-verify"),
    path("token/refresh/", views.CustomTokenRefreshView.as_view(), name="auth-token-refresh"),
    path("logout/", views.CustomLogoutView.as_view(), name="auth-logout"),

    # Social login
    path("login/google/", views.GoogleLoginAPIView.as_view(), name="auth-login-google"),
    path("login/facebook/", views.FacebookLoginAPIView.as_view(), name="auth-login-facebook"),
    path("login/linkedin/", views.LinkedinLoginAPIView.as_view(), name="auth-login-linkedin"),

    # OTP
    path("otp/email/", views.GenerateEmailOTPAPIView.as_view(), name="otp-email"),
    path("otp/phone/", views.GeneratePhoneOTPAPIView.as_view(), name="otp-phone"),
    path("otp/verify/", views.VerifyOTPAPIView.as_view(), name="otp-verify"),
    path("otp/resend/email/", views.ResendEmailOTPAPIView.as_view(), name="otp-resend-email"),
    path("otp/resend/phone/", views.ResendPhoneOTPAPIView.as_view(), name="otp-resend-phone"),

    # Registration
    path("register/", views.UserRegistrationAPIView.as_view(), name="register"),

    # Profile
    path("profile/", views.ProfileListAPIView.as_view(), name="profile"),
    path("profile/recent-activity/", views.RecentActivityListAPIView.as_view(), name="profile-recent-activity"),
    path("profile/name/", views.UpdateNameAPIView.as_view(), name="profile-update-name"),
    path("profile/picture/", views.UpdateProfilePictureAPIView.as_view(), name="profile-update-picture"),
    path("profile/password/", views.UpdatePasswordAPIView.as_view(), name="profile-update-password"),

    # Contact update (3-step)
    path("profile/contact/send-otp/", views.UpdateEmailRequestAPIView.as_view(), name="profile-contact-send-otp"),
    path("profile/contact/verify/", views.UpdateEmailVerifyAPIView.as_view(), name="profile-contact-verify"),
    path("profile/contact/update/", views.UpdateProfileWithTokenAPIView.as_view(), name="profile-contact-update"),

    # Password reset
    path("password-reset/send-otp/", views.PasswordResetSendOTPAPIView.as_view(), name="password-reset-send-otp"),
    path("password-reset/verify-otp/", views.PasswordResetVerifyOTPAPIView.as_view(), name="password-reset-verify-otp"),
    path("password-reset/reset/", views.PasswordResetAPIView.as_view(), name="password-reset"),
    path("password-reset/resend-otp/", views.ResendPasswordResetOTPAPIView.as_view(), name="password-reset-resend-otp"),

    # Account deletion
    path("account/delete/reason/", views.DeleteAccountReasonAPIView.as_view(), name="account-delete-reason"),
    path("account/delete/phone-password/", views.DeleteAccountPhonePasswordAPIView.as_view(), name="account-delete-phone-password"),
    path("account/delete/email-google/", views.DeleteAccountEmailGoogleAPIView.as_view(), name="account-delete-email-google"),

    # BDMRecruitScrapper SSO & service directory
    path("sso/handoff/", views.SsoHandoffAPIView.as_view(), name="auth-sso-handoff"),
    path("sso/exchange/", views.SsoExchangeAPIView.as_view(), name="auth-sso-exchange"),
    path("service/users/", views.ServiceUserListAPIView.as_view(), name="auth-service-users"),
]
