# from rest_framework import serializers
# from rest_framework.response import Response
# # from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
# from rest_framework_simplejwt.tokens import RefreshToken
# from authentication import helpers, models, services
# from authentication.models import Session, User
# # from rest_framework.exceptions import AuthenticationFailed
# from django.utils.translation import gettext_lazy as _
# import requests
# from lead_generation.settings import (
#     GOOGLE_CLIENT_ID_WEB,
#     GOOGLE_CLIENT_ID_ANDROID,
#     GOOGLE_CLIENT_ID_IOS,
#     FACEBOOK_USERINFO_URL,
#     FACEBOOK_APP_ID,
#     FACEBOOK_APP_SECRET,
#     FACEBOOK_DEBUG_TOKEN_URL,
#     LINKEDIN_CLIENT_ID,
#     LINKEDIN_CLIENT_SECRET,
#     LINKEDIN_DEBUG_TOKEN_URL,
#     LINKEDIN_USERINFO_URL,
# )
# from google.oauth2 import id_token as google_id_token
# from google.auth.transport import requests as google_requests
# from core.validations import CustomValidationError
# from authentication.helpers import safe_delete_file,handle_file_field_update,validate_email_or_phone_exist
# import phonenumbers


# class CustomTokenObtainPairSerializer(serializers.Serializer):

#     browserInfo = serializers.CharField(required=False, write_only=True)
#     ipAddress = serializers.CharField(required=False, write_only=True)
#     osInfo = serializers.CharField(required=False, write_only=True)
#     timezone = serializers.CharField(required=False, write_only=True)
#     location = serializers.JSONField(required=False, write_only=True)
#     deviceId = serializers.CharField(required=False, write_only=True)
#     phone = serializers.CharField(required=False, write_only=True)
#     email = serializers.EmailField(required=False, write_only=True)
#     password = serializers.CharField(write_only=True)
#     refresh = serializers.CharField(read_only=True)
#     access = serializers.CharField(read_only=True)

#     def validate(self, attrs):
#         # Extract email/phone and password from the request
#         email = attrs.get("email", None)
#         phone = attrs.get("phone", None)
#         password = attrs.get("password", None)

#         if not email and not phone:
#             raise CustomValidationError({"message":"Either email or phone is required."})

#         # Fetch user by email or phone
#         user = None
#         if email:
#             user = User.objects.filter(email=email).first()
#         elif phone:
#             user = User.objects.filter(phone=phone).first()

#         if user is None or not user.check_password(password):
#             raise CustomValidationError({"message":"Invalid login credentials."})

#         refresh = RefreshToken.for_user(user)
#         data = {
#             "refresh": str(refresh),
#             "access": str(refresh.access_token),
#         }
#         # Include additional user details in the response
#         data["user"] = user

#         return data


# class BaseAuthSerializer(serializers.Serializer):
#     """
#     Common flow to validate data and get user for all types of login method
#     """

#     browserInfo = serializers.CharField(required=False, write_only=True)
#     ipAddress = serializers.CharField(required=False, write_only=True)
#     osInfo = serializers.CharField(required=False, write_only=True)
#     timezone = serializers.CharField(required=False, write_only=True)
#     location = serializers.JSONField(required=False, write_only=True)
#     deviceId = serializers.CharField(required=False, write_only=True)

#     def get_user(self, validated_data) -> User:
#         raise NotImplementedError

#     def validate(self, validated_data):
#         user = self.get_user(validated_data)
#         if not user or user.is_active is False:
#             raise CustomValidationError(
#                 {"message":"No active account found with the given credentials"}
#             )
#         """
#         @TODO: User verification validate.
#         elif user.is_verified:
#             raise CustomValidationError(
#                 {"message":"User account is not verified."}
#             )
#         """
#         validated_data["user"] = user
#         return validated_data


# class SSOLoginSerializer(BaseAuthSerializer):
#     access_token = serializers.CharField()
#     login_method = 1  # Default value for generic SSO

#     def get_user(self, validated_data):
#         """
#         Authenticating using sso access token and retrieving user
#         """
#         email_address = self.get_email_from_token(validated_data["access_token"])
#         user, created = User.objects.get_or_create(email=email_address)
#         validated_data["request"] = self.context["request"]
#         if user:
#             services.save_session(validated_data["request"], user, self.login_method)
#         return user


# class GoogleLoginSerializer(BaseAuthSerializer):
#     access_token = serializers.CharField()  # Accept the ID token as 'access_token'
#     platform = serializers.CharField(required=False)
#     login_method = 2  # Specific value for Google login

#     def validate_access_token(self, access_token_value):
#         platform = self.initial_data.get("platform")
#         # print("Received token:", access_token_value[:20], "...", access_token_value[-20:] if len(access_token_value) > 40 else "")
#         if platform == "android":
#             GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID_ANDROID
#         elif platform == "ios":
#             GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID_IOS
#         elif platform == "web":
#             GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID_WEB
#         else:
#             raise CustomValidationError({"message": "Invalid platform"})
#         try:
#             idinfo = google_id_token.verify_oauth2_token(access_token_value, google_requests.Request(), GOOGLE_CLIENT_ID)
#         except Exception as e:
#             print("Google token verification error:", str(e))
#             raise CustomValidationError({"message": "Invalid or expired token"})
#         if idinfo.get("aud") != GOOGLE_CLIENT_ID:
#             raise CustomValidationError({"message": "Token was not issued for this app"})
#         if not idinfo.get("email_verified"):
#             raise CustomValidationError({"message": "Email not verified"})
#         self._google_email = idinfo.get("email")
#         return access_token_value

#     def get_user(self, validated_data):
#         email_address = self.get_email_from_token(validated_data["access_token"])
#         user, created = User.objects.get_or_create(email=email_address)
#         validated_data["request"] = self.context["request"]
#         if user:
#             services.save_session(validated_data["request"], user, self.login_method)
#         return user

#     def get_email_from_token(self, access_token_value):
#         return getattr(self, "_google_email", None)


# class FacebookLoginSerializer(SSOLoginSerializer):
#     login_method = 3  # Specific value for Facebook login

#     def validate_access_token(self, access_token):

#         debug_url = f"{FACEBOOK_DEBUG_TOKEN_URL}?input_token={access_token}&access_token={FACEBOOK_APP_ID}|{FACEBOOK_APP_SECRET}"
#         debug_response = requests.get(debug_url).json()

#         if "error" in debug_response or not debug_response["data"]["is_valid"]:
#             raise CustomValidationError(
#                 {"message":"Invalid or expired token"}
#             )

#         # Ensure the token is for your app
#         if debug_response["data"]["app_id"] != FACEBOOK_APP_ID:
#             raise CustomValidationError(
#                 {"message":"Token was not issued for this app"}
#             )

#         return access_token

#     def get_email_from_token(self, access_token):
#         try:
#             response = requests.get(
#                 f"{FACEBOOK_USERINFO_URL}?access_token={access_token}&fields=email"
#             )
#             if response.status_code == 200:
#                 data = response.json()

#                 email_address = data.get("email")
#                 return email_address
#             else:
#                 response.raise_for_status()
#         except requests.exceptions.RequestException as e:
#             raise CustomValidationError({"message": str(e)})
#         except ValueError:
#             raise CustomValidationError({"message": "Invalid JSON response"})


# class LinkedinLoginSerializer(SSOLoginSerializer):
#     login_method = 4  # Specific value for LinkedIn login

#     def validate_access_token(self, access_token):
#         """
#         Validate the Linkedin access token using the tokeninfo endpoint.
#         """
#         params = {
#             "client_id": LINKEDIN_CLIENT_ID,
#             "client_secret": LINKEDIN_CLIENT_SECRET,
#             "token": access_token,
#         }
#         response = requests.post(LINKEDIN_DEBUG_TOKEN_URL, data=params)
#         data = response.json()
#         if not data.get("active"):
#             raise CustomValidationError({"message": "Invalid or expired token"})
#         return access_token

#     def get_email_from_token(self, access_token):
#         try:
#             headers = {"Authorization": f"Bearer {access_token}"}
#             response = requests.get(f"{LINKEDIN_USERINFO_URL}", headers=headers)
#             if response.status_code == 200:
#                 data = response.json()
#                 email_address = data.get("email")
#                 return email_address
#             else:
#                 response.raise_for_status()
#         except requests.exceptions.RequestException as e:
#             raise CustomValidationError({"message": str(e)})
#         except ValueError:
#             raise CustomValidationError({"message": "Invalid JSON response"})


# class EmailVerifySerializer(serializers.Serializer):
#     email = serializers.EmailField()

#     def generate_otp(self):
#         """Helper function to call the service function."""
#         return services.generate_email_otp(self.validated_data["email"])


# class PhoneVerifySerializer(serializers.Serializer):
#     phone = serializers.CharField()

#     def generate_otp(self):
#         """Helper function to call the service function."""
#         return services.generate_phone_otp(self.validated_data["phone"])


# class OTPVerifySerializer(serializers.Serializer):
#     otp = serializers.CharField()
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)

#     def validate(self, attrs):
#         helpers.validate_email_or_phone_exist(attrs)
#         return attrs

#     def verify_otp(self):
#         email = self.validated_data.get("email", None)
#         phone = self.validated_data.get("phone", None)
#         return services.verify_email_or_phone_otp(
#             otp=self.validated_data["otp"], email=email, phone=phone
#         )


# class ConfirmPasswordInMixin(serializers.Serializer):
#     confirm_password = serializers.CharField(write_only=True)

#     def validate(self, attrs):
#         validated_data = super().validate(attrs)
#         validated_data = helpers.validate_confirm_password(attrs)
#         return validated_data


# class UserCreateSerializer(ConfirmPasswordInMixin, serializers.ModelSerializer):
#     """
#     Serializer for `User Registration` API
#     """

#     token = serializers.CharField(required=True, write_only=True)

#     class Meta:
#         model = models.User
#         fields = (
#             "first_name",
#             "last_name",
#             "email",
#             "phone",
#             "password",
#             "confirm_password",
#             "profile_picture",
#             # "cover_picture",
#             "designation",
#             # "links",
#             "token",
#         )
#         extra_kwargs = {
#             "password": {"write_only": True},
#             "profile_picture": {"required": False},
#             # "cover_picture": {"required": False},
#             "email": {"required": False},
#             "phone": {"required": False},
#             "designation": {"required": False},
#             # "links": {"required": False},
#         }

#     def validate(self, attrs):
#         validated_data = super().validate(attrs)
#         validated_data = helpers.validate_email_or_phone_exist(attrs)
#         return validated_data

#     def create(self, validated_data):
#         token = validated_data.pop("token")
#         services.validate_and_register_user(validated_data, token)
#         return super().create(validated_data)
    

        
# class PersonalInfoSerializer(serializers.ModelSerializer):
#     """
#     Serializer for user's personal information (profile API).
    
#     Supports GET, POST, PATCH operations with core profile fields only.
#     """
    
#     def to_internal_value(self, data):
#         """Handle null values for file fields."""
#         data = data.copy()
        
#         # Handle profile picture null values
#         if 'profile_picture' in data:
#             field_value = data.get('profile_picture')
#             if field_value:
#                 cleaned_value = str(field_value).strip('"\'')
#                 if cleaned_value.lower() in ['null', '', 'none']:
#                     data['profile_picture'] = None
        
#         return super().to_internal_value(data)
    
#     def validate_profile_picture(self, value):
#         """Allow null to clear the profile picture."""
#         return value

#     def update(self, instance, validated_data):
#         """Update user profile with proper file handling."""
#         # Handle profile picture updates
#         if 'profile_picture' in validated_data:
#             new_profile_picture = validated_data.get('profile_picture')
            
#             if new_profile_picture is not None:
#                 # Store old picture for cleanup
#                 old_profile_picture = instance.profile_picture
#                 instance.profile_picture = new_profile_picture
                
#                 # Clean up old file if it exists and is different
#                 if old_profile_picture and old_profile_picture != new_profile_picture:
#                     try:
#                         old_profile_picture.delete(save=False)
#                     except Exception:
#                         pass  # Silent fail for file cleanup
#             else:
#                 # Clear profile picture if explicitly set to None
#                 if instance.profile_picture:
#                     try:
#                         instance.profile_picture.delete(save=False)
#                     except Exception:
#                         pass
#                 instance.profile_picture = None
        
#         return super().update(instance, validated_data)

#     class Meta:
#         model = User
#         fields = [
#             "id",
#             "email", 
#             "phone",
#             "first_name",
#             "last_name",
#             "profile_picture",
#         ]
#         extra_kwargs = {
#             "id": {"read_only": True},
#             "email": {"read_only": True},  # Email updates through verification API
#             "phone": {"read_only": True},  # Phone updates through verification API
#             "first_name": {"required": False},
#             "last_name": {"required": False},
#             "profile_picture": {"required": False},
#         }
    
#     def to_representation(self, instance):
#         """
#         Always include both 'email' and 'phone' fields. If any is empty, set to None (null in JSON).
#         Also, set 'profile_picture' to None if empty.
#         """
#         data = super().to_representation(instance)
#         data['email'] = instance.email if instance.email and instance.email.strip() else None
#         data['phone'] = instance.phone if instance.phone and instance.phone.strip() else None
        
#         # Generate absolute URL for profile picture
#         profile_picture_url = None
#         if instance.profile_picture:
#             request = self.context.get('request')
#             if request:
#                 profile_picture_url = request.build_absolute_uri(instance.profile_picture.url)
#             else:
#                 profile_picture_url = instance.profile_picture.url
#         data['profile_picture'] = profile_picture_url
#         return data


# class UserSerializer(serializers.ModelSerializer):
#     """
#     Serializer for the User model.

#     Inherits from `serializers.ModelSerializer` to automatically handle serialization and deserialization of model fields.

#     Fields:
#         - `id`: The unique identifier of the user.
#         - `email`: The user's email address (only if registered with email).
#         - `phone`: The user's phone number (only if registered with phone).
#         - `first_name`: The user's first name.
#         - `last_name`: The user's last name.
#         - `profile_picture`: The user's profile picture URL or file path.
#     """

#     class Meta:
#         model = User
#         fields = [
#             "id",
#             "email",
#             "phone",
#             "first_name",
#             "last_name",
#             "profile_picture",
#         ]

#     def to_representation(self, instance):
#         """
#         Conditionally include only the relevant contact field based on user's registration method.
#         - If user registered with phone: include only 'phone' field
#         - If user registered with email: include only 'email' field
#         """
#         data = super().to_representation(instance)
        
#         # Check if user has a valid email (not null and not empty)
#         has_valid_email = instance.email and instance.email.strip()
#         # Check if user has a valid phone (not null and not empty)
#         has_valid_phone = instance.phone and instance.phone.strip()
        
#         # If user has valid email, remove phone field
#         if has_valid_email:
#             data.pop('phone', None)
#         # If user has valid phone, remove email field
#         elif has_valid_phone:
#             data.pop('email', None)
        
#         return data




# class SessionSerializer(serializers.ModelSerializer):
#     """
#     Serializer for the Session model.

#     Inherits from `serializers.ModelSerializer` to automatically handle serialization and deserialization of all model fields.
#     """

#     class Meta:
#         model = Session
#         fields = [
#             "id",
#             "start_time",
#             "end_time",
#             "remote_address",
#             "login_method",
#             "browser_info",
#             "ip_address",
#             "os_info",
#             "timezone",
#             "location",
#             "device_id",
#         ]



# class PasswordResetSendOTPSerializer(serializers.Serializer):
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)

#     def validate_phone(self, value):
#         if not value:
#             return value
#         try:
#             parsed = phonenumbers.parse(value, None)
#             if not phonenumbers.is_valid_number(parsed):
#                 raise serializers.ValidationError("Invalid phone number")
#             return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
#         except phonenumbers.NumberParseException:
#             raise serializers.ValidationError("Invalid phone number format")

#     def validate(self, attrs):
#         validate_email_or_phone_exist(attrs)
#         email = attrs.get("email")
#         phone = attrs.get("phone")
#         if email and not User.objects.filter(email=email).exists():
#             raise CustomValidationError({"message": "User with this email does not exist."})
#         if phone and not User.objects.filter(phone=phone).exists():
#             raise CustomValidationError({"message": "User with this phone number does not exist."})
#         return attrs

#     def send_otp(self):
#         email = self.validated_data.get("email")
#         phone = self.validated_data.get("phone")
#         return services.send_password_reset_otp(email=email, phone=phone)

# class PasswordResetVerifyOTPSerializer(serializers.Serializer):
#     otp = serializers.CharField(max_length=6, min_length=6)
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)

#     def validate_phone(self, value):
#         if not value:
#             return value
#         try:
#             parsed = phonenumbers.parse(value, None)
#             if not phonenumbers.is_valid_number(parsed):
#                 raise serializers.ValidationError("Invalid phone number")
#             return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
#         except phonenumbers.NumberParseException:
#             raise serializers.ValidationError("Invalid phone number format")

#     def validate(self, attrs):
#         validate_email_or_phone_exist(attrs)
#         return attrs

#     def verify_otp(self):
#         email = self.validated_data.get("email")
#         phone = self.validated_data.get("phone")
#         otp = self.validated_data["otp"]
#         return services.verify_password_reset_otp(otp=otp, email=email, phone=phone)

# class PasswordResetSerializer(serializers.Serializer):
#     token = serializers.CharField(required=True)
#     password = serializers.CharField(write_only=True)
#     confirm_password = serializers.CharField(write_only=True)
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)

#     def validate_phone(self, value):
#         if not value:
#             return value
#         try:
#             parsed = phonenumbers.parse(value, None)
#             if not phonenumbers.is_valid_number(parsed):
#                 raise serializers.ValidationError("Invalid phone number")
#             return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
#         except phonenumbers.NumberParseException:
#             raise serializers.ValidationError("Invalid phone number format")

#     def validate(self, attrs):
#         validate_email_or_phone_exist(attrs)
#         if attrs["password"] != attrs["confirm_password"]:
#             raise CustomValidationError({"message": "Passwords do not match."})
#         return attrs

#     def reset_password(self):
#         email = self.validated_data.get("email")
#         phone = self.validated_data.get("phone")
#         token = self.validated_data["token"]
#         password = self.validated_data["password"]
#         return services.reset_password(token=token, password=password, email=email, phone=phone)


# # Profile Update Serializers
# class UpdateContactRequestSerializer(serializers.Serializer):
#     """
#     Serializer for requesting contact update (email or phone).
#     Allows users to add or update either email or phone, regardless of registration method.
#     """
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)

#     def validate(self, attrs):
#         user = self.context['request'].user
#         email = attrs.get('email')
#         phone = attrs.get('phone')

#         if not email and not phone:
#             raise CustomValidationError({"message": "Either email or phone is required."})

#         # If updating email
#         if email:
#             if User.objects.filter(email=email).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This email is already in use."})

#         # If updating phone
#         if phone:
#             if User.objects.filter(phone=phone).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This phone number is already in use."})

#         return attrs

#     def send_otp(self):
#         user = self.context['request'].user
#         email = self.validated_data.get("email")
#         phone = self.validated_data.get("phone")

#         if email:
#             return services.send_email_update_otp(email)
#         elif phone:
#             return services.send_phone_update_otp(phone)

# # Legacy serializer for backward compatibility
# class UpdateEmailRequestSerializer(UpdateContactRequestSerializer):
#     """Legacy serializer - use UpdateContactRequestSerializer instead"""
#     pass


# class UpdateContactVerifySerializer(serializers.Serializer):
#     """
#     Serializer for verifying contact update (email or phone).
#     Allows users to verify either email or phone, regardless of registration method.
#     """
#     email = serializers.EmailField(required=False)
#     phone = serializers.CharField(required=False)
#     otp = serializers.CharField(max_length=6, min_length=6)

#     def validate(self, attrs):
#         user = self.context['request'].user
#         email = attrs.get('email')
#         phone = attrs.get('phone')

#         if not email and not phone:
#             raise CustomValidationError({"message": "Either email or phone is required for verification."})

#         if email and phone:
#             raise CustomValidationError({"message": "Provide only one of email or phone for verification."})

#         # If verifying email
#         if email:
#             if User.objects.filter(email=email).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This email is already in use."})
#         # If verifying phone
#         if phone:
#             if User.objects.filter(phone=phone).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This phone number is already in use."})
#         return attrs

#     def verify_otp_and_get_token(self):
#         user = self.context['request'].user
#         email = self.validated_data.get("email")
#         phone = self.validated_data.get("phone")
#         otp = self.validated_data["otp"]
        
#         if email:
#             return services.verify_email_otp_and_get_token(user, email, otp)
#         elif phone:
#             return services.verify_phone_otp_and_get_token(user, phone, otp)

# # Legacy serializer for backward compatibility
# class UpdateEmailVerifySerializer(UpdateContactVerifySerializer):
#     """Legacy serializer - use UpdateContactVerifySerializer instead"""
#     pass


# class ProfileUpdateSerializer(serializers.ModelSerializer):
#     """
#     Serializer for updating user profile via PATCH.
    
#     Supports updating first_name, last_name, and profile_picture
#     without any verification required.
#     """
    
#     class Meta:
#         model = User
#         fields = [
#             "first_name",
#             "last_name", 
#             "profile_picture",
#         ]
#         extra_kwargs = {
#             "first_name": {"required": False},
#             "last_name": {"required": False},
#             "profile_picture": {"required": False},
#         }
    
#     def to_internal_value(self, data):
#         """Handle null values for file fields."""
#         data = data.copy()
        
#         # Handle profile picture null values
#         if 'profile_picture' in data:
#             field_value = data.get('profile_picture')
#             if field_value:
#                 cleaned_value = str(field_value).strip('"\'')
#                 if cleaned_value.lower() in ['null', '', 'none']:
#                     data['profile_picture'] = None
        
#         return super().to_internal_value(data)
    
#     def validate_profile_picture(self, value):
#         """Allow null to clear the profile picture."""
#         return value
 
#     def update(self, instance, validated_data):
#         """Update user profile with proper file handling."""
#         # Handle profile picture updates
#         if 'profile_picture' in validated_data:
#             new_profile_picture = validated_data.get('profile_picture')
            
#             if new_profile_picture is not None:
#                 # Store old picture for cleanup
#                 old_profile_picture = instance.profile_picture
#                 instance.profile_picture = new_profile_picture
                
#                 # Clean up old file if it exists and is different
#                 if old_profile_picture and old_profile_picture != new_profile_picture:
#                     try:
#                         old_profile_picture.delete(save=False)
#                     except Exception:
#                         pass  # Silent fail for file cleanup
#             else:
#                 # Clear profile picture if explicitly set to None
#                 if instance.profile_picture:
#                     try:
#                         instance.profile_picture.delete(save=False)
#                     except Exception:
#                         pass
#                 instance.profile_picture = None
        
#         return super().update(instance, validated_data)
    
#     def to_representation(self, instance):
#         """Return full profile data including email and phone for response."""
#         data = super().to_representation(instance)
#         # Add email and phone to the response
#         data['id'] = instance.id
#         data['email'] = instance.email
#         data['phone'] = instance.phone
        
#         # Generate absolute URL for profile picture
#         profile_picture_url = None
#         if instance.profile_picture:
#             request = self.context.get('request')
#             if request:
#                 profile_picture_url = request.build_absolute_uri(instance.profile_picture.url)
#             else:
#                 profile_picture_url = instance.profile_picture.url
#         data['profile_picture'] = profile_picture_url
#         return data


# class UpdateContactWithTokenSerializer(serializers.Serializer):
#     """
#     Serializer for updating user contact (email or phone) using verification token.
#     Allows updating either email or phone, regardless of registration method.
#     """
#     token = serializers.CharField(
#         help_text="Verification token obtained from OTP verification"
#     )
#     new_email = serializers.EmailField(
#         required=False,
#         help_text="New email address to update to"
#     )
#     new_phone = serializers.CharField(
#         required=False,
#         help_text="New phone number to update to"
#     )

#     def to_internal_value(self, data):
#         data = data.copy()
#         if 'email' in data and 'new_email' not in data:
#             data['new_email'] = data['email']
#         if 'phone' in data and 'new_phone' not in data:
#             data['new_phone'] = data['phone']
#         return super().to_internal_value(data)

#     def validate(self, attrs):
#         user = self.context['request'].user
#         new_email = attrs.get('new_email')
#         new_phone = attrs.get('new_phone')

#         if not new_email and not new_phone:
#             raise CustomValidationError({"message": "Either new_email or new_phone is required."})

#         if new_email:
#             if User.objects.filter(email=new_email).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This email is already in use by another user."})
#         if new_phone:
#             if User.objects.filter(phone=new_phone).exclude(id=user.id).exists():
#                 raise CustomValidationError({"message": "This phone number is already in use by another user."})
#         return attrs

#     def update_contact_with_token(self):
#         user = self.context['request'].user
#         token = self.validated_data["token"]
#         new_email = self.validated_data.get("new_email")
#         new_phone = self.validated_data.get("new_phone")

#         if new_email:
#             return services.update_email_with_token(user, token, new_email)
#         elif new_phone:
#             return services.update_phone_with_token(user, token, new_phone)

# # Legacy serializer for backward compatibility  
# class UpdateProfileWithTokenSerializer(serializers.Serializer):
#     """
#     Legacy serializer for updating user email using verification token.
#     Use UpdateContactWithTokenSerializer instead for new implementations.
#     """
    
#     token = serializers.CharField(
#         help_text="Verification token obtained from email OTP verification"
#     )
#     new_email = serializers.EmailField(
#         help_text="New email address to update to"
#     )

#     def to_internal_value(self, data):
#         """
#         Clean and normalize input data before validation.
        
#         Handles legacy field names for backward compatibility.
#         """
#         data = data.copy()
        
#         # Handle legacy 'email' field mapping to 'new_email'
#         if 'email' in data and 'new_email' not in data:
#             data['new_email'] = data['email']
        
#         return super().to_internal_value(data)

#     def validate_new_email(self, value):
#         """
#         Validate that the new email is not already in use by another user.
        
#         Args:
#             value (str): Email address to validate
            
#         Returns:
#             str: Validated email address
            
#         Raises:
#             CustomValidationError: If email is already in use
#         """
#         user = self.context['request'].user
#         if User.objects.filter(email=value).exclude(id=user.id).exists():
#             raise CustomValidationError({
#                 "message": "This email is already in use by another user."
#             })
#         return value

#     def update_email_with_token(self):
#         """
#         Execute the email update using the verified token.
        
#         Returns:
#             Response: API response with updated user data
#         """
#         return services.update_email_with_token(
#             user=self.context['request'].user,
#             token=self.validated_data["token"],
#             new_email=self.validated_data["new_email"]
#         )


# class UpdatePasswordSerializer(serializers.Serializer):
#     current_password = serializers.CharField(write_only=True)
#     new_password = serializers.CharField(write_only=True)
#     confirm_new_password = serializers.CharField(write_only=True)

#     def validate(self, attrs):
#         user = self.context['request'].user
        
#         # Check current password
#         if not user.check_password(attrs['current_password']):
#             raise CustomValidationError({"message": "Current password is incorrect."})
        
#         # Check new password confirmation
#         if attrs['new_password'] != attrs['confirm_new_password']:
#             raise CustomValidationError({"message": "New passwords do not match."})
        
#         # Check if new password is different from current
#         if user.check_password(attrs['new_password']):
#             raise CustomValidationError({"message": "New password must be different from current password."})
        
#         return attrs

#     def update_password(self):
#         user = self.context['request'].user
#         new_password = self.validated_data['new_password']
#         return services.update_user_password(user, new_password)


# class DeleteAccountReasonSerializer(serializers.Serializer):
#     REASON_CHOICES = [
#         ('no_longer_need', 'No longer need the service'),
#         ('privacy_concerns', 'Privacy concerns'),
#         ('found_alternative', 'Found a better alternative'),
#         ('too_complicated', 'Too complicated to use'),
#         ('poor_performance', 'Poor performance'),
#         ('lack_of_features', 'Lack of features'),
#         ('cost_concerns', 'Cost concerns'),
#         ('other', 'Other'),
#     ]
    
#     reason = serializers.ChoiceField(choices=REASON_CHOICES)
#     additional_feedback = serializers.CharField(required=False, allow_blank=True, max_length=500)

#     def save_reason(self):
#         reason = self.validated_data['reason']
#         feedback = self.validated_data.get('additional_feedback', '')
#         user = self.context['request'].user
#         return services.save_deletion_reason(user, reason, feedback)


# class DeleteAccountPhonePasswordSerializer(serializers.Serializer):
#     phone = serializers.CharField()
#     current_password = serializers.CharField(write_only=True)

#     def validate(self, attrs):
#         user = self.context['request'].user
#         phone = attrs.get('phone')
#         password = attrs.get('current_password')
        
#         # Verify phone belongs to user
#         if user.phone != phone:
#             raise CustomValidationError({"message": "Phone number does not match your account."})
        
#         # Verify current password
#         if not user.check_password(password):
#             raise CustomValidationError({"message": "Current password is incorrect."})
        
#         return attrs

#     def delete_account_with_phone_password(self):
#         user = self.context['request'].user
#         return services.delete_account_with_phone_password(user)


# class DeleteAccountEmailGoogleSerializer(serializers.Serializer):
#     verification_method = serializers.ChoiceField(choices=[('google', 'Google'), ('email_password', 'Email with Password')])
    
#     # For Google verification
#     google_token = serializers.CharField(required=False)
    
#     # For email + password verification
#     email = serializers.EmailField(required=False)
#     current_password = serializers.CharField(required=False, write_only=True)

#     def validate(self, attrs):
#         user = self.context['request'].user
#         method = attrs.get('verification_method')
        
#         if method == 'google':
#             if not attrs.get('google_token'):
#                 raise CustomValidationError({"message": "Google token is required for Google verification."})
#         elif method == 'email_password':
#             email = attrs.get('email')
#             password = attrs.get('current_password')
            
#             if not email or not password:
#                 raise CustomValidationError({"message": "Email and current password are required for email verification."})
            
#             # Verify email belongs to user
#             if user.email != email:
#                 raise CustomValidationError({"message": "Email does not match your account."})
            
#             # Verify current password
#             if not user.check_password(password):
#                 raise CustomValidationError({"message": "Current password is incorrect."})
        
#         return attrs

#     def delete_account_with_email_google(self):
#         user = self.context['request'].user
#         method = self.validated_data['verification_method']
#         google_token = self.validated_data.get('google_token')
        
#         return services.delete_account_with_email_google(user, method, google_token)


# # Profile Update Serializers
# class UpdateNameSerializer(serializers.Serializer):
#     first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
#     last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)

#     def validate(self, attrs):
#         if not attrs.get('first_name') and not attrs.get('last_name'):
#             raise CustomValidationError({"message": "At least first name or last name must be provided."})
#         return attrs

#     def update_name(self):
#         user = self.context['request'].user
#         first_name = self.validated_data.get('first_name')
#         last_name = self.validated_data.get('last_name')
        
#         # Update user name fields
#         if first_name is not None:
#             user.first_name = first_name
#         if last_name is not None:
#             user.last_name = last_name
#         user.save()
        
#         # Generate absolute URL for profile picture
#         request = self.context['request']
#         profile_picture_url = None
#         if user.profile_picture:
#             profile_picture_url = request.build_absolute_uri(user.profile_picture.url)
        
#         return Response({
#             "message": "Name updated successfully.",
#             "user": {
#                 "id": user.id,
#                 "first_name": user.first_name,
#                 "last_name": user.last_name,
#                 "email": user.email,
#                 "phone": user.phone,
#                 "profile_picture": profile_picture_url
#             }
#         })


# class UpdateProfilePictureSerializer(serializers.Serializer):
#     profile_picture = serializers.ImageField(required=False, allow_null=True)

#     def validate_profile_picture(self, value):
#         """Allow null to clear the profile picture."""
#         return value

#     def update_profile_picture(self):
#         user = self.context['request'].user
#         new_profile_picture = self.validated_data.get('profile_picture')
        
#         # Handle profile picture updates
#         if new_profile_picture is not None:
#             # Simply assign the new profile picture
#             user.profile_picture = new_profile_picture
#         elif 'profile_picture' in self.validated_data:
#             # Clear profile picture if explicitly set to None
#             if user.profile_picture:
#                 try:
#                     user.profile_picture.delete(save=False)
#                 except Exception:
#                     pass
#             user.profile_picture = None
        
#         user.save()
        
#         # Always return email/phone as null if empty, and profile_picture as null if not set
#         request = self.context['request']
#         profile_picture_url = None
#         if user.profile_picture:
#             profile_picture_url = request.build_absolute_uri(user.profile_picture.url)
        
#         return Response({
#             "message": "Profile picture updated successfully.",
#             "user": {
#                 "id": user.id,
#                 "first_name": user.first_name,
#                 "last_name": user.last_name,
#                 "email": user.email if user.email and user.email.strip() else None,
#                 "phone": user.phone if user.phone and user.phone.strip() else None,
#                 "profile_picture": profile_picture_url
#             }
#         })


# authentication/serializers.py

import secrets
import requests
import phonenumbers

from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.response import Response

from google.oauth2 import id_token as google_id_token
from google.auth.transport import requests as google_requests

from lead_generation.settings import (
    GOOGLE_CLIENT_ID_WEB,
    GOOGLE_CLIENT_ID_ANDROID,
    GOOGLE_CLIENT_ID_IOS,
    FACEBOOK_USERINFO_URL,
    FACEBOOK_APP_ID,
    FACEBOOK_APP_SECRET,
    FACEBOOK_DEBUG_TOKEN_URL,
    LINKEDIN_CLIENT_ID,
    LINKEDIN_CLIENT_SECRET,
    LINKEDIN_DEBUG_TOKEN_URL,
    LINKEDIN_USERINFO_URL,
)

from authentication import helpers, models, services
from authentication.models import Session, User
from core.validations import CustomValidationError
from authentication.helpers import (
    handle_file_field_update,
    validate_email_or_phone_exist,
)


# =====================================================
# AUTH / LOGIN
# =====================================================

class CustomTokenObtainPairSerializer(serializers.Serializer):
    """
    Email/Phone + Password login that returns SimpleJWT refresh/access and user data.
    """

    browserInfo = serializers.CharField(required=False, write_only=True)
    ipAddress = serializers.CharField(required=False, write_only=True)
    osInfo = serializers.CharField(required=False, write_only=True)
    timezone = serializers.CharField(required=False, write_only=True)
    location = serializers.JSONField(required=False, write_only=True)
    deviceId = serializers.CharField(required=False, write_only=True)

    phone = serializers.CharField(required=False, write_only=True)
    email = serializers.EmailField(required=False, write_only=True)
    password = serializers.CharField(write_only=True)

    refresh = serializers.CharField(read_only=True)
    access = serializers.CharField(read_only=True)
    user = serializers.JSONField(read_only=True)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        email = attrs.get("email")
        phone = attrs.get("phone")
        password = attrs.get("password")

        if email:
            user = User.objects.filter(email=email).first()
        else:
            user = User.objects.filter(phone=phone).first()

        if user is None or not user.check_password(password):
            raise CustomValidationError({"message": "Invalid login credentials."})

        data = services.UserLoginService(user).authenticate()

        # optional: save session (if you want sessions for normal login too)
        request = self.context.get("request")
        if request:
            services.save_session(request, user, login_method=1)

        return data


class BaseAuthSerializer(serializers.Serializer):
    """
    Common flow to validate data and get user for all types of login method.
    """

    browserInfo = serializers.CharField(required=False, write_only=True)
    ipAddress = serializers.CharField(required=False, write_only=True)
    osInfo = serializers.CharField(required=False, write_only=True)
    timezone = serializers.CharField(required=False, write_only=True)
    location = serializers.JSONField(required=False, write_only=True)
    deviceId = serializers.CharField(required=False, write_only=True)

    def get_user(self, validated_data) -> User:
        raise NotImplementedError

    def validate(self, validated_data):
        user = self.get_user(validated_data)

        if not user or user.is_active is False:
            raise CustomValidationError({"message": "No active account found with the given credentials"})

        validated_data["user"] = user
        return validated_data


class SSOLoginSerializer(BaseAuthSerializer):
    """
    Base SSO login serializer; subclasses must implement get_email_from_token.
    """
    access_token = serializers.CharField()
    login_method = 1

    def get_email_from_token(self, access_token: str) -> str:
        raise NotImplementedError

    def get_user(self, validated_data):
        email_address = self.get_email_from_token(validated_data["access_token"])
        user, _ = User.objects.get_or_create(email=email_address)

        request = self.context.get("request")
        if request:
            services.save_session(request, user, self.login_method)

        return user


class GoogleLoginSerializer(SSOLoginSerializer):
    platform = serializers.CharField(required=False)
    login_method = 2

    def validate_access_token(self, value):
        platform = self.initial_data.get("platform")

        if platform == "android":
            client_id = GOOGLE_CLIENT_ID_ANDROID
        elif platform == "ios":
            client_id = GOOGLE_CLIENT_ID_IOS
        elif platform == "web":
            client_id = GOOGLE_CLIENT_ID_WEB
        else:
            raise CustomValidationError({"message": "Invalid platform"})

        try:
            idinfo = google_id_token.verify_oauth2_token(value, google_requests.Request(), client_id)
        except Exception:
            raise CustomValidationError({"message": "Invalid or expired token"})

        if idinfo.get("aud") != client_id:
            raise CustomValidationError({"message": "Token was not issued for this app"})
        if not idinfo.get("email_verified"):
            raise CustomValidationError({"message": "Email not verified"})

        self._google_email = idinfo.get("email")
        return value

    def get_email_from_token(self, access_token: str) -> str:
        return getattr(self, "_google_email", None)


class FacebookLoginSerializer(SSOLoginSerializer):
    login_method = 3

    def validate_access_token(self, access_token):
        debug_url = (
            f"{FACEBOOK_DEBUG_TOKEN_URL}"
            f"?input_token={access_token}"
            f"&access_token={FACEBOOK_APP_ID}|{FACEBOOK_APP_SECRET}"
        )
        debug_response = requests.get(debug_url).json()

        if "error" in debug_response or not debug_response.get("data", {}).get("is_valid"):
            raise CustomValidationError({"message": "Invalid or expired token"})

        if debug_response["data"].get("app_id") != FACEBOOK_APP_ID:
            raise CustomValidationError({"message": "Token was not issued for this app"})

        return access_token

    def get_email_from_token(self, access_token: str) -> str:
        try:
            response = requests.get(f"{FACEBOOK_USERINFO_URL}?access_token={access_token}&fields=email")
            response.raise_for_status()
            data = response.json()
            return data.get("email")
        except Exception as e:
            raise CustomValidationError({"message": str(e)})


class LinkedinLoginSerializer(SSOLoginSerializer):
    login_method = 4

    def validate_access_token(self, access_token):
        params = {
            "client_id": LINKEDIN_CLIENT_ID,
            "client_secret": LINKEDIN_CLIENT_SECRET,
            "token": access_token,
        }
        response = requests.post(LINKEDIN_DEBUG_TOKEN_URL, data=params)
        data = response.json()
        if not data.get("active"):
            raise CustomValidationError({"message": "Invalid or expired token"})
        return access_token

    def get_email_from_token(self, access_token: str) -> str:
        try:
            headers = {"Authorization": f"Bearer {access_token}"}
            response = requests.get(LINKEDIN_USERINFO_URL, headers=headers)
            response.raise_for_status()
            data = response.json()
            return data.get("email")
        except Exception as e:
            raise CustomValidationError({"message": str(e)})


# =====================================================
# OTP (REGISTER / RESET)
# =====================================================

class EmailVerifySerializer(serializers.Serializer):
    email = serializers.EmailField()

    def generate_otp(self):
        return services.generate_email_otp(self.validated_data["email"])


class PhoneVerifySerializer(serializers.Serializer):
    phone = serializers.CharField()

    def generate_otp(self):
        return services.generate_phone_otp(self.validated_data["phone"])


class OTPVerifySerializer(serializers.Serializer):
    otp = serializers.CharField()
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)
        return attrs

    def verify_otp(self):
        return services.verify_email_or_phone_otp(
            otp=self.validated_data["otp"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


# =====================================================
# REGISTRATION
# =====================================================

class ConfirmPasswordInMixin(serializers.Serializer):
    confirm_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        validated = super().validate(attrs)
        validated = helpers.validate_confirm_password(validated)
        return validated


class UserCreateSerializer(ConfirmPasswordInMixin, serializers.ModelSerializer):
    token = serializers.CharField(required=True, write_only=True)

    class Meta:
        model = models.User
        fields = (
            "first_name", "last_name", "email", "phone",
            "password", "confirm_password",
            "profile_picture", "designation",
            "token",
        )
        extra_kwargs = {
            "password": {"write_only": True},
            "profile_picture": {"required": False, "allow_null": True},
            "email": {"required": False},
            "phone": {"required": False},
            "designation": {"required": False},
        }

    def create(self, validated_data):
        token = validated_data.pop("token")
        services.validate_and_register_user(validated_data, token)

        raw_password = validated_data.pop("password")
        validated_data.pop("confirm_password", None)

        # ---- AUTO USERNAME FIX ----
        user_field_names = {f.name for f in User._meta.get_fields()}
        if "username" in user_field_names and not validated_data.get("username"):
            base = validated_data.get("email") or validated_data.get("phone") or "user"
            # keep it unique even if base repeats
            validated_data["username"] = f"{base}_{secrets.token_hex(4)}"

        user = User(**validated_data)
        user.set_password(raw_password)
        user.save()
        return user

# =====================================================
# USER PROFILE (GET/PATCH)
# =====================================================

class PersonalInfoSerializer(serializers.ModelSerializer):
    """
    User profile serializer (id/email/phone readonly; name + profile_picture updatable).
    """

    class Meta:
        model = User
        fields = ["id", "email", "phone", "first_name", "last_name", "profile_picture"]
        extra_kwargs = {
            "id": {"read_only": True},
            "email": {"read_only": True},
            "phone": {"read_only": True},
            "first_name": {"required": False, "allow_blank": True},
            "last_name": {"required": False, "allow_blank": True},
            "profile_picture": {"required": False, "allow_null": True},
        }

    def to_internal_value(self, data):
        data = data.copy()
        if "profile_picture" in data:
            val = data.get("profile_picture")
            if val is not None:
                cleaned = str(val).strip("\"'")
                if cleaned.lower() in ("null", "none", ""):
                    data["profile_picture"] = None
        return super().to_internal_value(data)

    def update(self, instance, validated_data):
        # file handling
        handle_file_field_update(instance, "profile_picture", validated_data)
        validated_data.pop("profile_picture", None)

        instance = super().update(instance, validated_data)
        instance.save()
        return instance

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["email"] = instance.email if instance.email and instance.email.strip() else None
        data["phone"] = instance.phone if instance.phone and instance.phone.strip() else None

        request = self.context.get("request")
        if instance.profile_picture:
            data["profile_picture"] = (
                request.build_absolute_uri(instance.profile_picture.url)
                if request else instance.profile_picture.url
            )
        else:
            data["profile_picture"] = None

        return data


class ProfileUpdateSerializer(PersonalInfoSerializer):
    """
    Alias to keep your existing API stable if you already use ProfileUpdateSerializer.
    """
    pass


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "phone", "first_name", "last_name", "profile_picture"]

    def to_representation(self, instance):
        data = super().to_representation(instance)

        has_valid_email = instance.email and instance.email.strip()
        has_valid_phone = instance.phone and instance.phone.strip()

        if has_valid_email:
            data.pop("phone", None)
        elif has_valid_phone:
            data.pop("email", None)

        request = self.context.get("request")
        if instance.profile_picture:
            data["profile_picture"] = (
                request.build_absolute_uri(instance.profile_picture.url)
                if request else instance.profile_picture.url
            )
        else:
            data["profile_picture"] = None

        return data


class SessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Session
        fields = [
            "id",
            "start_time",
            "end_time",
            "remote_address",
            "login_method",
            "browser_info",
            "ip_address",
            "os_info",
            "timezone",
            "location",
            "device_id",
        ]


# =====================================================
# PASSWORD RESET
# =====================================================

class PasswordResetSendOTPSerializer(serializers.Serializer):
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate_phone(self, value):
        if not value:
            return value
        try:
            parsed = phonenumbers.parse(value, None)
            if not phonenumbers.is_valid_number(parsed):
                raise serializers.ValidationError("Invalid phone number")
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
        except phonenumbers.NumberParseException:
            raise serializers.ValidationError("Invalid phone number format")

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and not User.objects.filter(email=email).exists():
            raise CustomValidationError({"message": "User with this email does not exist."})
        if phone and not User.objects.filter(phone=phone).exists():
            raise CustomValidationError({"message": "User with this phone number does not exist."})

        return attrs

    def send_otp(self):
        return services.send_password_reset_otp(
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


class PasswordResetVerifyOTPSerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=6, min_length=6)
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)
        return attrs

    def verify_otp(self):
        # Returns {"message": "...", "token": "..."} from services
        return services.verify_email_or_phone_otp(
            otp=self.validated_data["otp"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


class PasswordResetSerializer(serializers.Serializer):
    token = serializers.CharField(required=True)
    password = serializers.CharField(write_only=True)
    confirm_password = serializers.CharField(write_only=True)
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        if attrs["password"] != attrs["confirm_password"]:
            raise CustomValidationError({"message": "Passwords do not match."})

        return attrs

    def reset_password(self):
        return services.reset_password(
            token=self.validated_data["token"],
            new_password=self.validated_data["password"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


# =====================================================
# CONTACT UPDATE (EMAIL/PHONE)
# =====================================================

class UpdateContactRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        user = self.context["request"].user
        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and User.objects.filter(email=email).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This email is already in use."})

        if phone and User.objects.filter(phone=phone).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This phone number is already in use."})

        return attrs

    def send_otp(self):
        email = self.validated_data.get("email")
        phone = self.validated_data.get("phone")

        if email:
            return services.generate_email_otp(email)
        return services.generate_phone_otp(phone)


# Legacy serializer for backward compatibility
class UpdateEmailRequestSerializer(UpdateContactRequestSerializer):
    """
    Legacy serializer - use UpdateContactRequestSerializer instead.
    """
    pass


class UpdateContactVerifySerializer(serializers.Serializer):
    email = serializers.EmailField(required=False)
    phone = serializers.CharField(required=False)
    otp = serializers.CharField(max_length=6, min_length=6)

    def validate(self, attrs):
        validate_email_or_phone_exist(attrs)

        user = self.context["request"].user
        email = attrs.get("email")
        phone = attrs.get("phone")

        if email and User.objects.filter(email=email).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This email is already in use."})

        if phone and User.objects.filter(phone=phone).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This phone number is already in use."})

        return attrs

    def verify_otp_and_get_token(self):
        return services.verify_email_or_phone_otp(
            otp=self.validated_data["otp"],
            email=self.validated_data.get("email"),
            phone=self.validated_data.get("phone"),
        )


# Legacy serializer for backward compatibility
class UpdateEmailVerifySerializer(UpdateContactVerifySerializer):
    """
    Legacy serializer - use UpdateContactVerifySerializer instead.
    """
    pass


class UpdateContactWithTokenSerializer(serializers.Serializer):
    token = serializers.CharField(help_text="Verification token obtained from OTP verification")
    new_email = serializers.EmailField(required=False)
    new_phone = serializers.CharField(required=False)

    def to_internal_value(self, data):
        data = data.copy()
        if "email" in data and "new_email" not in data:
            data["new_email"] = data["email"]
        if "phone" in data and "new_phone" not in data:
            data["new_phone"] = data["phone"]
        return super().to_internal_value(data)

    def validate(self, attrs):
        user = self.context["request"].user
        new_email = attrs.get("new_email")
        new_phone = attrs.get("new_phone")

        if not new_email and not new_phone:
            raise CustomValidationError({"message": "Either new_email or new_phone is required."})

        if new_email and User.objects.filter(email=new_email).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This email is already in use by another user."})

        if new_phone and User.objects.filter(phone=new_phone).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This phone number is already in use by another user."})

        return attrs

    def update_contact_with_token(self):
        user = self.context["request"].user
        token = self.validated_data["token"]

        if self.validated_data.get("new_email"):
            return services.update_email_with_token(user, token, self.validated_data["new_email"])

        return services.update_phone_with_token(user, token, self.validated_data["new_phone"])


class UpdateProfileWithTokenSerializer(serializers.Serializer):
    """
    Legacy serializer for updating user email using verification token.
    Use UpdateContactWithTokenSerializer instead for new implementations.
    """
    token = serializers.CharField(help_text="Verification token obtained from email OTP verification")
    new_email = serializers.EmailField(help_text="New email address to update to")

    def to_internal_value(self, data):
        data = data.copy()
        if "email" in data and "new_email" not in data:
            data["new_email"] = data["email"]
        return super().to_internal_value(data)

    def validate_new_email(self, value):
        user = self.context["request"].user
        if User.objects.filter(email=value).exclude(id=user.id).exists():
            raise CustomValidationError({"message": "This email is already in use by another user."})
        return value

    def update_email_with_token(self):
        return services.update_email_with_token(
            user=self.context["request"].user,
            token=self.validated_data["token"],
            new_email=self.validated_data["new_email"],
        )


# =====================================================
# PASSWORD UPDATE (LOGGED IN)
# =====================================================

class UpdatePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)
    confirm_new_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = self.context["request"].user

        if not user.check_password(attrs["current_password"]):
            raise CustomValidationError({"message": "Current password is incorrect."})

        if attrs["new_password"] != attrs["confirm_new_password"]:
            raise CustomValidationError({"message": "New passwords do not match."})

        if user.check_password(attrs["new_password"]):
            raise CustomValidationError({"message": "New password must be different from current password."})

        return attrs

    def update_password(self):
        return services.update_user_password(self.context["request"].user, self.validated_data["new_password"])


# =====================================================
# PROFILE SMALL UPDATES (LEGACY STYLE)
# =====================================================

class UpdateNameSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def validate(self, attrs):
        if not attrs.get("first_name") and not attrs.get("last_name"):
            raise CustomValidationError({"message": "At least first name or last name must be provided."})
        return attrs

    def update_name(self):
        user = self.context["request"].user
        request = self.context["request"]

        first_name = self.validated_data.get("first_name")
        last_name = self.validated_data.get("last_name")

        if first_name is not None:
            user.first_name = first_name
        if last_name is not None:
            user.last_name = last_name

        user.save()

        profile_picture_url = None
        if getattr(user, "profile_picture", None):
            profile_picture_url = request.build_absolute_uri(user.profile_picture.url)

        return Response(
            {
                "message": "Name updated successfully.",
                "user": {
                    "id": user.id,
                    "first_name": user.first_name,
                    "last_name": user.last_name,
                    "email": user.email if user.email and user.email.strip() else None,
                    "phone": user.phone if user.phone and user.phone.strip() else None,
                    "profile_picture": profile_picture_url,
                },
            }
        )


class UpdateProfilePictureSerializer(serializers.Serializer):
    profile_picture = serializers.ImageField(required=False, allow_null=True)

    def validate_profile_picture(self, value):
        return value

    def update_profile_picture(self):
        user = self.context["request"].user
        request = self.context["request"]

        # Use the same file-safe logic as profile serializer
        validated = {"profile_picture": self.validated_data.get("profile_picture")}
        handle_file_field_update(user, "profile_picture", validated)
        user.save(update_fields=["profile_picture"])

        profile_picture_url = None
        if user.profile_picture:
            profile_picture_url = request.build_absolute_uri(user.profile_picture.url)

        return Response(
            {
                "message": "Profile picture updated successfully.",
                "user": {
                    "id": user.id,
                    "first_name": user.first_name,
                    "last_name": user.last_name,
                    "email": user.email if user.email and user.email.strip() else None,
                    "phone": user.phone if user.phone and user.phone.strip() else None,
                    "profile_picture": profile_picture_url,
                },
            }
        )


# =====================================================
# ACCOUNT DELETION (SOFT)
# =====================================================

class DeleteAccountSerializer(serializers.Serializer):
    """
    Simple delete endpoint (soft delete).
    """
    def delete_account(self):
        return services.delete_user_account(self.context["request"].user)


class DeleteAccountReasonSerializer(serializers.Serializer):
    REASON_CHOICES = [
        ("no_longer_need", "No longer need the service"),
        ("privacy_concerns", "Privacy concerns"),
        ("found_alternative", "Found a better alternative"),
        ("too_complicated", "Too complicated to use"),
        ("poor_performance", "Poor performance"),
        ("lack_of_features", "Lack of features"),
        ("cost_concerns", "Cost concerns"),
        ("other", "Other"),
    ]

    reason = serializers.ChoiceField(choices=REASON_CHOICES)
    additional_feedback = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def save_reason(self):
        reason = self.validated_data["reason"]
        feedback = self.validated_data.get("additional_feedback", "")
        user = self.context["request"].user
        return services.save_deletion_reason(user, reason, feedback)


class DeleteAccountPhonePasswordSerializer(serializers.Serializer):
    phone = serializers.CharField()
    current_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = self.context["request"].user
        phone = attrs.get("phone")
        password = attrs.get("current_password")

        if user.phone != phone:
            raise CustomValidationError({"message": "Phone number does not match your account."})

        if not user.check_password(password):
            raise CustomValidationError({"message": "Current password is incorrect."})

        return attrs

    def delete_account_with_phone_password(self):
        user = self.context["request"].user
        return services.delete_account_with_phone_password(user)


class DeleteAccountEmailGoogleSerializer(serializers.Serializer):
    verification_method = serializers.ChoiceField(
        choices=[("google", "Google"), ("email_password", "Email with Password")]
    )

    google_token = serializers.CharField(required=False)
    email = serializers.EmailField(required=False)
    current_password = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        user = self.context["request"].user
        method = attrs.get("verification_method")

        if method == "google":
            if not attrs.get("google_token"):
                raise CustomValidationError({"message": "Google token is required for Google verification."})

        elif method == "email_password":
            email = attrs.get("email")
            password = attrs.get("current_password")

            if not email or not password:
                raise CustomValidationError({"message": "Email and current password are required for email verification."})

            if user.email != email:
                raise CustomValidationError({"message": "Email does not match your account."})

            if not user.check_password(password):
                raise CustomValidationError({"message": "Current password is incorrect."})

        return attrs

    def delete_account_with_email_google(self):
        user = self.context["request"].user
        method = self.validated_data["verification_method"]
        google_token = self.validated_data.get("google_token")
        return services.delete_account_with_email_google(user, method, google_token)
