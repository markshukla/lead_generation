from django.db.models import Min
from drf_spectacular.utils import extend_schema, extend_schema_view
from numpy import generic
from rest_framework import generics
from rest_framework.permissions import IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken
from core.mixins import PublicAPIMixin
from master.serializers import StatusCodeSerializer
from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
    TokenVerifyView,
)
from rest_framework import status
from rest_framework.response import Response
from authentication import api_descriptions, serializers, services, models
from core.views import PostServiceAPIView

@extend_schema(**api_descriptions.CUSTOM_JWT_LOGIN_DESCRIPTION)
class CustomTokenObtainPairView(TokenObtainPairView):
    """
    Customizes the token obtain pair view to handle custom login logic.

    Inherits from `TokenObtainPairView` to provide base functionality for obtaining access tokens.
    Uses a custom serializer `CustomTokenObtainPairSerializer` for additional validation and data processing.
    Overrides the `post` method to call the `custom_login` service, which likely handles:
        - Session creation
        - User data updates
        - Custom claim addition to the token
        - Response modification
    """

    serializer_class = serializers.CustomTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        """
        Handles the POST request to obtain a token.

        Calls the parent class's `post` method to get the initial response.
        Passes the request and response to the `custom_login` service for further processing.
        Returns the modified response from the service.
        """
        response = super().post(request, *args, **kwargs)
        response = services.custom_login(request, response)
        if response.status_code == 200:
            response.data["message"] = "Logged in successfully"
        return response


class BaseLoginAPIView(PublicAPIMixin, PostServiceAPIView):
    """
    Common login flow for all types of user login.
    """

    serializer_class = None

    def get_response_payload(self, results):
        return results

    def process_request(self, request, serializer):
        user = serializer.validated_data["user"]
        response_data = services.UserLoginService(user).autheticate()
        response_data["message"] = "Logged in successfully"
        return response_data


@extend_schema_view(
    post=extend_schema(**api_descriptions.GoogleLoginAPIView_POST),
)
class GoogleLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.GoogleLoginSerializer


@extend_schema_view(
    post=extend_schema(**api_descriptions.FacebookLoginAPIView_POST),
)
class FacebookLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.FacebookLoginSerializer


@extend_schema_view(
    post=extend_schema(**api_descriptions.LinkedinLoginAPIView_POST),
)
class LinkedinLoginAPIView(BaseLoginAPIView):
    serializer_class = serializers.LinkedinLoginSerializer


@extend_schema(description=api_descriptions.CUSTOM_LOGOUT_DESCRIPTION)
class CustomLogoutView(generics.ListAPIView):
    """
    View for handling user logout.

    Inherits from `ListAPIView` to leverage its basic structure, although we don't use the queryset or typical list operations.
    Uses `StatusCodeSerializer` to return a simple status code response.
    Requires authentication (`IsAuthenticated` permission class).
    """

    queryset = []
    permission_classes = [IsAuthenticated]
    serializer_class = StatusCodeSerializer

    def list(self, request, *args, **kwargs):
        """
        Handles the GET request for logout.

        Calls the `services.custom_logout` function to perform logout actions, which likely:
            - Invalidates tokens
            - Clears session data
            - Potentially logs the logout event
        Returns the response from the `services.custom_logout` function, which typically indicates success or failure.
        """

        return services.custom_logout(request)


@extend_schema(description=api_descriptions.TOKEN_VERIFY_DESCRIPTION)
class CustomTokenVerifyView(TokenVerifyView):
    """
    Customizes the token verification view.

    Inherits from `TokenVerifyView` to provide base functionality for verifying tokens.
    Extends the base behavior by potentially adding custom logic in subclasses or overriding methods.
    """

    pass


@extend_schema(description=api_descriptions.TOKEN_REFRESH_DESCRIPTION)
class CustomTokenRefreshView(TokenRefreshView):
    """
    Customizes the token refresh view.

    Inherits from `TokenRefreshView` to provide base functionality for refreshing access tokens.
    Extends the behavior by adding logic to potentially extend session end time upon successful refresh.
    """

    def post(self, request, *args, **kwargs):
        """
        Processes POST requests to refresh access tokens.

        Calls the parent class's `post` method to handle the base token refresh logic.
        - This likely retrieves the refresh token from the request data, validates it,
          and generates a new access token pair.

        Checks the response status code (200 indicates successful refresh).
        If refresh is successful:

            - Extracts the user ID from the decoded refresh token using `RefreshToken`.

            - Calls `services.extend_session_end_time(user_id)` to potentially extend the session
              end time for the user (implementation details in `services`).

            - Catches exceptions (e.g., invalid token) but doesn't explicitly handle them.

        Returns the response from the parent class (containing the new access token pair).
        """
        response = super().post(request, *args, **kwargs)

        if response.status_code == 200:
            # Decode the refresh token to get the user ID
            refresh_token = request.data.get("refresh")
            if refresh_token:
                try:
                    token = RefreshToken(refresh_token)
                    user_id = token["user_id"]
                    services.extend_session_end_time(user_id)
                except Exception as e:
                    # Handle exceptions (e.g., invalid token)
                    pass

        return response


@extend_schema(description=api_descriptions.GENERATE_EMAIL_OTP_DESCRIPTION)
class GenerateEmailOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API for generating OTP for email verification.
    """

    serializer_class = serializers.EmailVerifySerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.generate_otp()


@extend_schema(description=api_descriptions.GENERATE_PHONE_OTP_DESCRIPTION)
class GeneratePhoneOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API for generating OTP for phone verification.
    """

    serializer_class = serializers.PhoneVerifySerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.generate_otp()


@extend_schema(description=api_descriptions.VERIFY_OTP_DESCRIPTION)
class VerifyOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    serializer_class = serializers.OTPVerifySerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.verify_otp()


@extend_schema(**api_descriptions.USER_REGISTRATION_DESCRIPTION)
class UserRegistrationAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    User registration API. This endpoint should be used to allow
    new registration.
    """

    serializer_class = serializers.UserCreateSerializer

    def create(self, request, *args, **kwargs):
        super().create(request, *args, **kwargs)
        return Response({"message": "User registered successfully"}, status=status.HTTP_201_CREATED)



@extend_schema_view(
    get=extend_schema(description=api_descriptions.PROFILE_LIST_DESCRIPTION),
    post=extend_schema(
        description=api_descriptions.PROFILE_UPDATE_DESCRIPTION,
        request={
            "multipart/form-data": {
                "type": "object",
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string", 
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "format": "binary",
                        "description": "Profile picture file upload"
                    }
                }
            },
            "application/json": {
                "type": "object",
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string",
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "nullable": True,
                        "description": "Set to null to remove profile picture"
                    }
                }
            }
        }
    ),
    patch=extend_schema(
        description=api_descriptions.PROFILE_UPDATE_DESCRIPTION,
        request={
            "multipart/form-data": {
                "type": "object",
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string",
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "format": "binary",
                        "description": "Profile picture file upload"
                    }
                }
            },
            "application/json": {
                "type": "object", 
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string",
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "nullable": True,
                        "description": "Set to null to remove profile picture"
                    }
                }
            }
        }
    ),
    put=extend_schema(
        description=api_descriptions.PROFILE_UPDATE_DESCRIPTION,
        request={
            "multipart/form-data": {
                "type": "object",
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string",
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "format": "binary",
                        "description": "Profile picture file upload"
                    }
                }
            },
            "application/json": {
                "type": "object",
                "properties": {
                    "first_name": {
                        "type": "string",
                        "description": "User's first name"
                    },
                    "last_name": {
                        "type": "string",
                        "description": "User's last name"
                    },
                    "profile_picture": {
                        "type": "string",
                        "nullable": True,
                        "description": "Set to null to remove profile picture"
                    }
                }
            }
        }
    ),
)
class ProfileListAPIView(generics.ListCreateAPIView, generics.UpdateAPIView):
    """
    View for retrieving and updating a user's profile information.

    GET: Retrieves the current user's profile information
    POST: Creates/updates the current user's profile information  
    PATCH: Partial update of the current user's profile
    PUT: Full update of the current user's profile
    
    Requires authentication for all operations.
    """

    serializer_class = serializers.PersonalInfoSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_object(self):
        """Return the current authenticated user for POST/PATCH/PUT operations."""
        return self.request.user

    def get_queryset(self):
        """
        Customizes the queryset to retrieve only the current user's profile.

        Filters users by ID to match the currently authenticated user's ID (`self.request.user.id`).
        Returns the queryset containing the user profile information.
        """
        return models.User.objects.filter(id=self.request.user.id)
    
    def perform_create(self, serializer):
        """Handle POST requests - update existing user instead of creating new one."""
        serializer.instance = self.request.user
        serializer.save()

    def patch(self, request, *args, **kwargs):
        """Handle PATCH requests for partial updates."""
        return self.partial_update(request, *args, **kwargs)
    
    def put(self, request, *args, **kwargs):
        """Handle PUT requests for full updates."""
        return self.update(request, *args, **kwargs)



@extend_schema(description=api_descriptions.RECENT_ACTIVITY_LIST_DESCRIPTION)
class RecentActivityListAPIView(generics.ListAPIView):
    """
    View for retrieving a user's recent activity (login sessions).

    Inherits from `ListAPIView` to leverage its functionality for retrieving and listing data.
    Sets `serializer_class` to `serializers.SessionSerializer` to serialize session data.

    """

    serializer_class = serializers.SessionSerializer

    def get_queryset(self):
        """
        Customizes the queryset to retrieve the current user's recent login sessions.
        Filters sessions by user ID to match the currently authenticated user's ID (`self.request.user.id`).
        Selects related data from the "user" field using `select_related`.
        Orders sessions by start time in descending order (`-start_time`) to show the most recent first.
        Returns the queryset containing the user's recent login sessions.
        """

        queryset = (
            models.Session.objects.select_related("user")
            .filter(user_id=self.request.user.id)
            .order_by("-start_time")
        )
        return queryset

    def list(self, request, *args, **kwargs):
        """
        Processes the request, retrieves sessions, and adds additional data to the response.
        Calls the parent class's `list` method to retrieve the list of sessions using the custom queryset.
        Extracts the current user's ID from the request.
        Calculates the number of distinct devices used for logins:
            - Filters sessions for the current user with non-null device IDs (`device_id__isnull=False`).
            - Uses `.values("device_id")` to select only the "device_id" field.
            - Applies `.distinct()` to remove duplicates.
            - Counts the number of distinct devices using `.count()`.
        Finds the time of the first login:
            - Filters sessions for the current user.
            - Uses `.aggregate(first_login=Min("start_time"))` to get the minimum start time.
            - Extracts the "first_login" value from the aggregated result.
        Adds the calculated data ("distinct_device_count" and "first_login") to the response data.
        Returns the modified response object.
        """

        response = super().list(request, *args, **kwargs)
        user_id = self.request.user.id
        distinct_devices_count = (
            models.Session.objects.filter(user_id=user_id, device_id__isnull=False)
            .values("device_id")
            .distinct()
            .count()
        )

        first_login = (
            models.Session.objects.filter(user_id=user_id).aggregate(
                first_login=Min("start_time")
            )
        )["first_login"]

        response.data["distinct_device_count"] = distinct_devices_count
        response.data["first_login"] = first_login
        return response
    

@extend_schema(description=api_descriptions.PASSWORD_RESET_SEND_OTP_DESCRIPTION)
class PasswordResetSendOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API to send OTP for password reset via email or phone.
    """
    serializer_class = serializers.PasswordResetSendOTPSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.send_otp()

@extend_schema(description=api_descriptions.PASSWORD_RESET_VERIFY_OTP_DESCRIPTION)
class PasswordResetVerifyOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API to verify OTP for password reset.
    """
    serializer_class = serializers.PasswordResetVerifyOTPSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.verify_otp()

@extend_schema(description=api_descriptions.PASSWORD_RESET_DESCRIPTION)
class PasswordResetAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API to reset password using a valid temporary token.
    """
    serializer_class = serializers.PasswordResetSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.reset_password()


@extend_schema(description=api_descriptions.RESEND_EMAIL_OTP_DESCRIPTION)
class ResendEmailOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API for resending OTP for email verification.
    """
    serializer_class = serializers.EmailVerifySerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.generate_otp()


@extend_schema(description=api_descriptions.RESEND_PHONE_OTP_DESCRIPTION)
class ResendPhoneOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API for resending OTP for phone verification.
    """
    serializer_class = serializers.PhoneVerifySerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.generate_otp()


@extend_schema(description=api_descriptions.RESEND_PASSWORD_RESET_OTP_DESCRIPTION)
class ResendPasswordResetOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
    """
    API to resend OTP for password reset via email or phone.
    """
    serializer_class = serializers.PasswordResetSendOTPSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.send_otp()


# Profile Update APIs

@extend_schema(description=api_descriptions.UPDATE_EMAIL_REQUEST_DESCRIPTION)
class UpdateEmailRequestAPIView(generics.CreateAPIView):
    """
    API to send OTP for contact update (auto-detects email/phone).
    """
    serializer_class = serializers.UpdateContactRequestSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.send_otp()


@extend_schema(description=api_descriptions.UPDATE_EMAIL_VERIFY_DESCRIPTION)
class UpdateEmailVerifyAPIView(generics.CreateAPIView):
    """
    API to verify OTP and get token for contact update (auto-detects email/phone).
    """
    serializer_class = serializers.UpdateContactVerifySerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.verify_otp_and_get_token()


# @extend_schema(
#     description=api_descriptions.UPDATE_PROFILE_WITH_TOKEN_DESCRIPTION,
#     request={
#         "application/json": {
#             "type": "object",
#             "properties": {
#                 "token": {
#                     "type": "string",
#                     "description": "Verification token from Step 2 (valid for 10 minutes)",
#                 },
#                 "email": {
#                     "type": "string",
#                     "format": "email",
#                     "description": "New email address to update to (final destination email)",
#                 }
#             },
#             "required": ["token", "email"],
#         }
#     },
#     responses={
#         200: {
#             "description": "Email updated successfully",
#             "content": {
#                 "application/json": {
#                     "example": {
#                         "message": "Email updated successfully.",
#                         "user": {
#                             "id": 123,
#                             "email": "newemail@example.com",
#                             "first_name": "John",
#                             "profile_picture": "https://example.com/media/profile_pics/user_123.jpg"
#                         }
#                     }
#                 }
#             }
#         },
#         400: {"description": "Invalid/expired token or email already taken"},
#         401: {"description": "Authentication required"}
#     }
# )
class UpdateProfileWithTokenAPIView(generics.CreateAPIView):
    """
    Complete contact update using verification token (Step 3).
    
    This endpoint finalizes the contact update process by:
    - Auto-detecting if user registered with email or phone
    - Validating the verification token from Step 2
    - Updating email or phone based on registration method
    
    Content-Type: application/json
    Authentication: Required
    Token Expiry: 10 minutes
    """
    serializer_class = serializers.UpdateContactWithTokenSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        """Process the contact update with token validation."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.update_contact_with_token()


@extend_schema(description=api_descriptions.UPDATE_PASSWORD_DESCRIPTION)
class UpdatePasswordAPIView(generics.UpdateAPIView):
    """
    API to update user password after verifying current password.
    """
    serializer_class = serializers.UpdatePasswordSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        return self.request.user

    def update(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.update_password()


# Account Deletion APIs

@extend_schema(description=api_descriptions.DELETE_ACCOUNT_REASON_DESCRIPTION)
class DeleteAccountReasonAPIView(generics.CreateAPIView):
    """
    API to collect user's reason for account deletion.
    """
    serializer_class = serializers.DeleteAccountReasonSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.save_reason()


@extend_schema(description=api_descriptions.DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION)
class DeleteAccountPhonePasswordAPIView(generics.CreateAPIView):
    """
    API to delete account using phone + current password verification (Option 1).
    """
    serializer_class = serializers.DeleteAccountPhonePasswordSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.delete_account_with_phone_password()


@extend_schema(description=api_descriptions.DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION)
class DeleteAccountEmailGoogleAPIView(generics.CreateAPIView):
    """
    API to delete account using email/google verification (Option 2).
    """
    serializer_class = serializers.DeleteAccountEmailGoogleSerializer
    permission_classes = [IsAuthenticated]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.delete_account_with_email_google()


# Profile Update APIs
@extend_schema(
    description=api_descriptions.UPDATE_NAME_DESCRIPTION,
    request={
        "application/json": {
            "type": "object",
            "properties": {
                "first_name": {
                    "type": "string",
                    "description": "User's first name"
                },
                "last_name": {
                    "type": "string",
                    "description": "User's last name"
                }
            }
        }
    },
    responses={
        200: {
            "description": "Name updated successfully",
            "content": {
                "application/json": {
                    "example": {
                        "message": "Name updated successfully.",
                        "user": {
                            "id": 123,
                            "first_name": "John",
                            "last_name": "Doe",
                            "email": "john@example.com",
                            "phone": None,
                            "profile_picture": "https://backend.buildmycv.in/media/profile_pics/user_123.jpg"
                        }
                    }
                }
            }
        },
        400: {
            "description": "Validation error",
            "content": {
                "application/json": {
                    "example": {
                        "message": "At least first name or last name must be provided."
                    }
                }
            }
        }
    }
)
class UpdateNameAPIView(generics.UpdateAPIView):
    """
    API to update user's first name and/or last name.
    """
    serializer_class = serializers.UpdateNameSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        """Return the current authenticated user."""
        return self.request.user

    def patch(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.update_name()


@extend_schema(
    description=api_descriptions.UPDATE_PROFILE_PICTURE_DESCRIPTION,
    request={
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "profile_picture": {
                    "type": "string",
                    "format": "binary",
                    "description": "Profile picture file upload"
                }
            }
        },
        "application/json": {
            "type": "object",
            "properties": {
                "profile_picture": {
                    "type": "string",
                    "nullable": True,
                    "description": "Set to null to remove profile picture"
                }
            }
        }
    },
    responses={
        200: {
            "description": "Profile picture updated successfully",
            "content": {
                "application/json": {
                    "example": {
                        "message": "Profile picture updated successfully.",
                        "user": {
                            "id": 123,
                            "first_name": "John",
                            "last_name": "Doe",
                            "email": "john@example.com",
                            "phone": None,
                            "profile_picture": "https://backend.buildmycv.in/media/profile_pics/user_123.jpg"
                        }
                    }
                }
            }
        },
        400: {
            "description": "Validation error",
            "content": {
                "application/json": {
                    "example": {
                        "message": "Invalid image format or file too large."
                    }
                }
            }
        }
    }
)
class UpdateProfilePictureAPIView(generics.UpdateAPIView):
    """
    API to upload/update user's profile picture.
    """
    serializer_class = serializers.UpdateProfilePictureSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        """Return the current authenticated user."""
        return self.request.user

    def patch(self, request, *args, **kwargs):
        # Handle null values for profile picture before validation
        data = request.data.copy()
        if 'profile_picture' in data:
            field_value = data.get('profile_picture')
            if field_value:
                cleaned_value = str(field_value).strip('"\'')
                if cleaned_value.lower() in ['null', '', 'none']:
                    data['profile_picture'] = None
        
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        return serializer.update_profile_picture()








# from django.db.models import Min
# from rest_framework import generics, status
# from rest_framework.permissions import IsAuthenticated
# from rest_framework.response import Response
# from rest_framework_simplejwt.tokens import RefreshToken
# from rest_framework_simplejwt.views import (
#     TokenObtainPairView,
#     TokenRefreshView,
#     TokenVerifyView,
# )
# from drf_spectacular.utils import extend_schema, extend_schema_view

# from core.mixins import PublicAPIMixin
# from core.views import PostServiceAPIView
# from master.serializers import StatusCodeSerializer

# from authentication import (
#     api_descriptions,
#     serializers,
#     services,
#     models,
# )

# # =====================================================
# # AUTH / LOGIN
# # =====================================================

# @extend_schema(description=api_descriptions.CUSTOM_JWT_LOGIN_DESCRIPTION)
# class CustomTokenObtainPairView(TokenObtainPairView):
#     serializer_class = serializers.CustomTokenObtainPairSerializer

#     def post(self, request, *args, **kwargs):
#         response = super().post(request, *args, **kwargs)
#         response = services.custom_login(request, response)
#         if response.status_code == 200:
#             response.data["message"] = "Logged in successfully"
#         return response


# class BaseLoginAPIView(PublicAPIMixin, PostServiceAPIView):
#     serializer_class = None

#     def get_response_payload(self, results):
#         return results

#     def process_request(self, request, serializer):
#         user = serializer.validated_data["user"]
#         data = services.UserLoginService(user).autheticate()
#         data["message"] = "Logged in successfully"
#         return data


# @extend_schema_view(post=extend_schema(**api_descriptions.GoogleLoginAPIView_POST))
# class GoogleLoginAPIView(BaseLoginAPIView):
#     serializer_class = serializers.GoogleLoginSerializer


# @extend_schema_view(post=extend_schema(**api_descriptions.FacebookLoginAPIView_POST))
# class FacebookLoginAPIView(BaseLoginAPIView):
#     serializer_class = serializers.FacebookLoginSerializer


# @extend_schema_view(post=extend_schema(**api_descriptions.LinkedinLoginAPIView_POST))
# class LinkedinLoginAPIView(BaseLoginAPIView):
#     serializer_class = serializers.LinkedinLoginSerializer


# # =====================================================
# # LOGOUT / TOKEN
# # =====================================================

# @extend_schema(description=api_descriptions.CUSTOM_LOGOUT_DESCRIPTION)
# class CustomLogoutView(generics.ListAPIView):
#     queryset = []
#     serializer_class = StatusCodeSerializer
#     permission_classes = [IsAuthenticated]

#     def list(self, request, *args, **kwargs):
#         return services.custom_logout(request)


# @extend_schema(description=api_descriptions.TOKEN_VERIFY_DESCRIPTION)
# class CustomTokenVerifyView(TokenVerifyView):
#     pass


# @extend_schema(description=api_descriptions.TOKEN_REFRESH_DESCRIPTION)
# class CustomTokenRefreshView(TokenRefreshView):

#     def post(self, request, *args, **kwargs):
#         response = super().post(request, *args, **kwargs)
#         if response.status_code == 200:
#             refresh = request.data.get("refresh")
#             if refresh:
#                 try:
#                     token = RefreshToken(refresh)
#                     services.extend_session_end_time(token["user_id"])
#                 except Exception:
#                     pass
#         return response


# # =====================================================
# # OTP / VERIFICATION
# # =====================================================

# @extend_schema(description=api_descriptions.GENERATE_EMAIL_OTP_DESCRIPTION)
# class GenerateEmailOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.EmailVerifySerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.generate_otp()


# @extend_schema(description=api_descriptions.GENERATE_PHONE_OTP_DESCRIPTION)
# class GeneratePhoneOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PhoneVerifySerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.generate_otp()


# @extend_schema(description=api_descriptions.VERIFY_OTP_DESCRIPTION)
# class VerifyOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.OTPVerifySerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.verify_otp()


# @extend_schema(description=api_descriptions.RESEND_EMAIL_OTP_DESCRIPTION)
# class ResendEmailOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.EmailVerifySerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.generate_otp()


# @extend_schema(description=api_descriptions.RESEND_PHONE_OTP_DESCRIPTION)
# class ResendPhoneOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PhoneVerifySerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.generate_otp()


# # =====================================================
# # REGISTRATION
# # =====================================================

# @extend_schema(**api_descriptions.USER_REGISTRATION_DESCRIPTION)
# class UserRegistrationAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.UserCreateSerializer

#     def create(self, request, *args, **kwargs):
#         super().create(request, *args, **kwargs)
#         return Response(
#             {"message": "User registered successfully"},
#             status=status.HTTP_201_CREATED,
#         )


# # =====================================================
# # PROFILE
# # =====================================================


# @extend_schema_view(
#     get=extend_schema(description=api_descriptions.PROFILE_LIST_DESCRIPTION),
#     patch=extend_schema(description=api_descriptions.PROFILE_UPDATE_DESCRIPTION),
#     put=extend_schema(description=api_descriptions.PROFILE_UPDATE_DESCRIPTION),
# )
# class UserProfileView(generics.RetrieveUpdateAPIView):
#     serializer_class = serializers.PersonalInfoSerializer
#     permission_classes = [IsAuthenticated]
#     pagination_class = None

#     def get_object(self):
#         return self.request.user


# @extend_schema_view(
#     get=extend_schema(description=api_descriptions.PROFILE_LIST_DESCRIPTION),
#     post=extend_schema(description=api_descriptions.PROFILE_UPDATE_DESCRIPTION),
#     patch=extend_schema(description=api_descriptions.PROFILE_UPDATE_DESCRIPTION),
#     put=extend_schema(description=api_descriptions.PROFILE_UPDATE_DESCRIPTION),
# )
# class ProfileListAPIView(
#     generics.ListCreateAPIView,
#     generics.UpdateAPIView,
# ):
#     serializer_class = serializers.PersonalInfoSerializer
#     permission_classes = [IsAuthenticated]
#     pagination_class = None

#     def get_queryset(self):
#         return models.User.objects.filter(id=self.request.user.id)

#     def get_object(self):
#         return self.request.user

#     def perform_create(self, serializer):
#         serializer.instance = self.request.user
#         serializer.save()


# # =====================================================
# # RECENT ACTIVITY
# # =====================================================

# @extend_schema(description=api_descriptions.RECENT_ACTIVITY_LIST_DESCRIPTION)
# class RecentActivityListAPIView(generics.ListAPIView):
#     serializer_class = serializers.SessionSerializer
#     permission_classes = [IsAuthenticated]

#     def get_queryset(self):
#         return (
#             models.Session.objects
#             .select_related("user")
#             .filter(user_id=self.request.user.id)
#             .order_by("-start_time")
#         )

#     def list(self, request, *args, **kwargs):
#         response = super().list(request, *args, **kwargs)
#         user_id = request.user.id

#         response.data["distinct_device_count"] = (
#             models.Session.objects
#             .filter(user_id=user_id, device_id__isnull=False)
#             .values("device_id")
#             .distinct()
#             .count()
#         )

#         response.data["first_login"] = (
#             models.Session.objects
#             .filter(user_id=user_id)
#             .aggregate(first_login=Min("start_time"))
#             .get("first_login")
#         )
#         return response


# # =====================================================
# # PASSWORD RESET
# # =====================================================

# @extend_schema(description=api_descriptions.PASSWORD_RESET_SEND_OTP_DESCRIPTION)
# class PasswordResetSendOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PasswordResetSendOTPSerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.send_otp()


# @extend_schema(description=api_descriptions.RESEND_PASSWORD_RESET_OTP_DESCRIPTION)
# class ResendPasswordResetOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PasswordResetSendOTPSerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.send_otp()


# @extend_schema(description=api_descriptions.PASSWORD_RESET_VERIFY_OTP_DESCRIPTION)
# class PasswordResetVerifyOTPAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PasswordResetVerifyOTPSerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.verify_otp()


# @extend_schema(description=api_descriptions.PASSWORD_RESET_DESCRIPTION)
# class PasswordResetAPIView(PublicAPIMixin, generics.CreateAPIView):
#     serializer_class = serializers.PasswordResetSerializer

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.reset_password()


# # =====================================================
# # CONTACT UPDATE (EMAIL / PHONE)
# # =====================================================

# @extend_schema(description=api_descriptions.UPDATE_EMAIL_REQUEST_DESCRIPTION)
# class UpdateEmailRequestAPIView(generics.CreateAPIView):
#     serializer_class = serializers.UpdateContactRequestSerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.send_otp()


# @extend_schema(description=api_descriptions.UPDATE_EMAIL_VERIFY_DESCRIPTION)
# class UpdateEmailVerifyAPIView(generics.CreateAPIView):
#     serializer_class = serializers.UpdateContactVerifySerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.verify_otp_and_get_token()


# class UpdateProfileWithTokenAPIView(generics.CreateAPIView):
#     serializer_class = serializers.UpdateContactWithTokenSerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.update_contact_with_token()


# # =====================================================
# # PASSWORD / ACCOUNT
# # =====================================================

# @extend_schema(description=api_descriptions.UPDATE_PASSWORD_DESCRIPTION)
# class UpdatePasswordAPIView(generics.UpdateAPIView):
#     serializer_class = serializers.UpdatePasswordSerializer
#     permission_classes = [IsAuthenticated]

#     def get_object(self):
#         return self.request.user

#     def update(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.update_password()


# @extend_schema(description=api_descriptions.DELETE_ACCOUNT_REASON_DESCRIPTION)
# class DeleteAccountReasonAPIView(generics.CreateAPIView):
#     serializer_class = serializers.DeleteAccountReasonSerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.save_reason()


# @extend_schema(description=api_descriptions.DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION)
# class DeleteAccountPhonePasswordAPIView(generics.CreateAPIView):
#     serializer_class = serializers.DeleteAccountPhonePasswordSerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.delete_account_with_phone_password()


# @extend_schema(description=api_descriptions.DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION)
# class DeleteAccountEmailGoogleAPIView(generics.CreateAPIView):
#     serializer_class = serializers.DeleteAccountEmailGoogleSerializer
#     permission_classes = [IsAuthenticated]

#     def create(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.delete_account_with_email_google()


# # =====================================================
# # PROFILE FIELD UPDATES
# # =====================================================

# @extend_schema(description=api_descriptions.UPDATE_NAME_DESCRIPTION)
# class UpdateNameAPIView(generics.UpdateAPIView):
#     serializer_class = serializers.UpdateNameSerializer
#     permission_classes = [IsAuthenticated]

#     def get_object(self):
#         return self.request.user

#     def patch(self, request, *args, **kwargs):
#         serializer = self.get_serializer(data=request.data)
#         serializer.is_valid(raise_exception=True)
#         return serializer.update_name()


# @extend_schema(description=api_descriptions.UPDATE_PROFILE_PICTURE_DESCRIPTION)
# class UpdateProfilePictureAPIView(generics.UpdateAPIView):
#     serializer_class = serializers.UpdateProfilePictureSerializer
#     permission_classes = [IsAuthenticated]

#     def get_object(self):
#         return self.request.user

#     def patch(self, request, *args, **kwargs):
#         data = request.data.copy()
#         if "profile_picture" in data:
#             value = data.get("profile_picture")
#             if str(value).lower() in ["null", "none", ""]:
#                 data["profile_picture"] = None

#             serializer = self.get_serializer(data=data)
#             serializer.is_valid(raise_exception=True)
#         return serializer.update_profile_picture()
