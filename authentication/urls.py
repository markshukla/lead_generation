# from django.urls import path
# from authentication import views

# urlpatterns = [
#     # User Authentication and Token Management
#     path('login/', views.CustomTokenObtainPairView.as_view(), name='custom_token_obtain_pair'),
#     path("login/google",views.GoogleLoginAPIView.as_view(),name="google_auth_login_api",),
#     path("login/facebook",views.FacebookLoginAPIView.as_view(),name="facebook_auth_login_api",),
#     path("login/linkedin",views.LinkedinLoginAPIView.as_view(),name="linkedin_auth_login_api",),
#     path('logout/', views.CustomLogoutView.as_view(), name='logout'),
#     path('verify/', views.CustomTokenVerifyView.as_view(), name='token_verify'),
#     path('refresh/', views.CustomTokenRefreshView.as_view(), name='token_refresh'),

#     # User Registration
#     path("verify-email", views.GenerateEmailOTPAPIView.as_view(),name="verify-email",),
#     path("verify-phone", views.GeneratePhoneOTPAPIView.as_view(),name="verify-phone",),
#     path("verify-otp", views.VerifyOTPAPIView.as_view(),name="verify-otp",),
#     path("register", views.UserRegistrationAPIView.as_view(),name="user-register-api",),

#     # User Profile and Activity
#     path('profile', views.ProfileListAPIView.as_view(), name='profile'),
#     path('profile/recent-activity', views.RecentActivityListAPIView.as_view(), name='profile-recent-activity'),
    
#     # User reset password
#     path("password-reset/send-otp", views.PasswordResetSendOTPAPIView.as_view(), name="password-reset-send-otp"),
#     path("password-reset/verify-otp", views.PasswordResetVerifyOTPAPIView.as_view(), name="password-reset-verify-otp"),
#     path("password-reset/change-password", views.PasswordResetAPIView.as_view(), name="password-reset"),
    
#     #Resend Otp Apis
#     path("password-reset/resend-otp", views.ResendPasswordResetOTPAPIView.as_view(), name="password-reset-resend-otp"),
#     path("resend-email-otp", views.ResendEmailOTPAPIView.as_view(), name="resend-email-otp"),
#     path("resend-phone-otp", views.ResendPhoneOTPAPIView.as_view(), name="resend-phone-otp"),

#     # Profile Update APIs
#     path("profile/update-contact/send-otp", views.UpdateEmailRequestAPIView.as_view(), name="update-email-request"),
#     path("profile/update-contact/verify", views.UpdateEmailVerifyAPIView.as_view(), name="update-email-verify"),
#     path("profile/update-contact/update", views.UpdateProfileWithTokenAPIView.as_view(), name="update-profile-with-token"),
#     path("profile/update-password", views.UpdatePasswordAPIView.as_view(), name="update-password"),
#     path("profile/update-name", views.UpdateNameAPIView.as_view(), name="update-name"),
#     path("profile/update-picture", views.UpdateProfilePictureAPIView.as_view(), name="update-profile-picture"),
    
#     # Account Deletion APIs
#     path("profile/delete-account/reason", views.DeleteAccountReasonAPIView.as_view(), name="delete-account-reason"),
#     path("profile/delete-account/phone-password", views.DeleteAccountPhonePasswordAPIView.as_view(), name="delete-account-phone-password"),
#     path("profile/delete-account/email-google", views.DeleteAccountEmailGoogleAPIView.as_view(), name="delete-account-email-google"),

# ]

