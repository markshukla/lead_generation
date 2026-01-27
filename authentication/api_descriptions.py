# CUSTOM_JWT_LOGIN_DESCRIPTION = """
# This endpoint authenticates a user and issues JSON Web Tokens (JWT) for access and refresh.

# **Required Fields:**
# - `email` (string): The email address of the user. (Either email or phone is required)
# - `phone` (string): The phone number of the user. (Either email or phone is required)
# - `password` (string): The password of the user.

# **Optional Fields:**
# - `browserInfo` (string): Information about the user's browser.
# - `ipAddress` (string): The IP address of the user.
# - `osInfo` (string): Information about the user's operating system.
# - `timezone` (string): The user's timezone.
# - `location` (string): The user's location.
# - `deviceId` (string): The user's device's unique ID.


# **Response:**
# On successful authentication, the API returns an access token and a refresh token. The access token is used to authenticate subsequent requests, and the refresh token is used to obtain a new access token when the current one expires.
# The duration of the access token and refresh token will changed during the development process.
# """

# # Base Login Params
# BaseLoginParams = {
#     "browserInfo": {
#         "type": "string",
#         "description": "Information about the user's browser.",
#     },
#     "ipAddress": {
#         "type": "string",
#         "description": "The IP address of the user.",
#     },
#     "osInfo": {
#         "type": "string",
#         "description": "Information about the user's operating system.",
#     },
#     "timezone": {
#         "type": "string",
#         "description": "The user's timezone.",
#     },
#     "location": {
#         "type": "string",
#         "description": "The user's location.",
#         "default": {},
#     },
#     "deviceId": {
#         "type": "string",
#         "description": "The user's device's unique ID.",
#     },
# }

# # Google Login API
# GoogleLoginAPIView_POST = {
#     "description": f"""
#     **Description:** This endpoint authenticates a user using google access_token (which should be the Google ID token/credential) and issues JSON Web Tokens (JWT) for access and refresh.
    
#     **Required Fields:**
#     - `access_token` (string): The Google ID token (credential) obtained from google login.
#     - `platform` (string): The platform of the user. (web, android, ios)

#     **Optional Fields:**
#     - `browserInfo` (string): Information about the user's browser.
#     - `ipAddress` (string): The IP address of the user.
#     - `osInfo` (string): Information about the user's operating system.
#     - `timezone` (string): The user's timezone.
#     - `location` (string): The user's location.
#     - `deviceId` (string): The user's device's unique ID.
#     """,
#     "request": {
#         "application/json": {
#             "type": "object",
#             "properties": {
#                 "access_token": {
#                     "type": "string",
#                     "description": "Google ID token (credential) of the user.",
#                 },
#                 "platform": {
#                     "type": "string",
#                     "description": "The platform of the user.",
#                     "default": "web",
#                 },
#                 **BaseLoginParams,
#             },
#             "required": ["access_token"],
#         }
#     },
# }

# # Facebook Login API
# FacebookLoginAPIView_POST = {
#     "description": f"""
#     **Description:** This endpoint authenticates a user using facebook token and issues JSON Web Tokens (JWT) for access and refresh.
    
#     **Required Fields:**
#     - `access_token` (string): The access token obtained from facebook login.
    
#     **Optional Fields:**
#     - `browserInfo` (string): Information about the user's browser.
#     - `ipAddress` (string): The IP address of the user.
#     - `osInfo` (string): Information about the user's operating system.
#     - `timezone` (string): The user's timezone.
#     - `location` (string): The user's location.
#     - `deviceId` (string): The user's device's unique ID.
#     """,
#     "request": {
#         "application/json": {
#             "type": "object",
#             "properties": {
#                 "access_token": {
#                     "type": "string",
#                     "description": "Facebook access token of the user.",
#                 },
#                 **BaseLoginParams,
#             },
#             "required": ["access_token"],
#         }
#     },
# }

# # Linkedin Login API
# LinkedinLoginAPIView_POST = {
#     "description": f"""
#     **Description:** This endpoint authenticates a user using linkedin token and issues JSON Web Tokens (JWT) for access and refresh.
    
    
#     **Required Fields:**
#     - `access_token` (string): The access token obtained from linkedin login.
    
#     **Optional Fields:**
#     - `browserInfo` (string): Information about the user's browser.
#     - `ipAddress` (string): The IP address of the user.
#     - `osInfo` (string): Information about the user's operating system.
#     - `timezone` (string): The user's timezone.
#     - `location` (string): The user's location.
#     - `deviceId` (string): The user's device's unique ID.
#     """,
#     "request": {
#         "application/json": {
#             "type": "object",
#             "properties": {
#                 "access_token": {
#                     "type": "string",
#                     "description": "Facebook access token of the user.",
#                 },
#                 **BaseLoginParams,
#             },
#             "required": ["access_token"],
#         }
#     },
# }


# CUSTOM_LOGOUT_DESCRIPTION = """
# **Description:**
# This endpoint logs out the authenticated user by ending their session. The session end time is recorded on the server side. The frontend is responsible for deleting the access and refresh tokens.

# **Response:**
# On successful logout, the API confirms the session has been ended.

# **Note:**
# - The user must be authenticated to access this endpoint.
# """

# TOKEN_VERIFY_DESCRIPTION = """
# **Description:**
# This endpoint verifies the validity of an access token.

# **Request Body Parameters:**
# - `token` (string): The access token to be verified.

# **Response:**
# - If the token is valid, the API returns a success status 200.
# - If the token is invalid or expired, appropriate error messages are returned.

# **Note:**
# - This endpoint is used to verify the validity of access tokens before making authenticated requests.
# """

# TOKEN_REFRESH_DESCRIPTION = """
# **Description:**
# This endpoint refreshes an expired access token using a valid refresh token.

# **Request Body Parameters:**
# - `refresh` (string): The refresh token obtained during login.

# **Response:**
# On successful token refresh, the API returns a new access token.

# **Note:**
# - This endpoint requires a valid refresh token to be provided.
# """

# GENERATE_EMAIL_OTP_DESCRIPTION = """
# **Description:**
# This endpoint generates and sends an OTP for email verification.

# **Request Body Parameters:**
# - `email` (string): The email address of the user.

# **Response:**
# The API sends the OTP on the provided email address.
# """

# GENERATE_PHONE_OTP_DESCRIPTION = """
# **Description:**
# This endpoint generates and sends an OTP for phone verification.

# **Request Body Parameters:**
# - `phone` (string): The phone number of the user.

# **Response:**
# The API sends the OTP on the provided phone number.
# """

# VERIFY_OTP_DESCRIPTION = """
# **Description:**
# This endpoint verifies the OTP for email or phone verification.

# **Request Body Parameters:**
# - `otp` (string): The OTP to be verified.
# - `email` (string): The email address of the user (Not required if phone is provided).
# - `phone` (string): The phone number of the user (Not required if email is provided).

# """


# PROFILE_LIST_DESCRIPTION = """
# **Description:**
# This endpoint retrieves the profile details of the authenticated user. It returns the user's information.

# **Response:**
# The API returns the profile information of the authenticated user.

# **Note:**
# - The user must be authenticated to access this endpoint.
# """

# PROFILE_UPDATE_DESCRIPTION = """
# **Update User Profile (PATCH/POST/PUT)**

# **Description:**
# This endpoint allows authenticated users to update their profile information directly without any verification process.

# **Content-Type:** `multipart/form-data` (for file uploads) or `application/json`

# **Request Parameters:**

# **first_name** *(string, optional)*
# - User's first name
# - Can be updated directly without verification
# - Set to empty string to clear

# **last_name** *(string, optional)*  
# - User's last name
# - Can be updated directly without verification
# - Set to empty string to clear

# **profile_picture** *(file, optional)*
# - Profile picture file upload
# - **Format:** `string($binary)`
# - **File Types:** JPG, JPEG, PNG, GIF
# - **Max Size:** Typically 5MB (check server settings)
# - **Special Options:**
#   - Upload new image file to update existing picture
#   - Send empty value or null to remove current picture
#   - Old picture is automatically cleaned up when new one is uploaded

# **Example Request (Text Fields Only):**
# ```json
# PATCH /api/auth/profile/
# Content-Type: application/json

# {
#     "first_name": "John",
#     "last_name": "Doe"
# }
# ```

# **Example Request (With File Upload):**
# ```
# PATCH /api/auth/profile/
# Content-Type: multipart/form-data

# first_name: John
# last_name: Doe
# profile_picture: [Choose file] (Binary file upload)
# ```

# **Example Request (Remove Profile Picture):**
# ```json
# PATCH /api/auth/profile/
# Content-Type: application/json

# {
#     "first_name": "John",
#     "profile_picture": null
# }
# ```

# **Success Response:**
# ```json
# {
#     "id": 15,
#     "email": null,
#     "phone": "7781911392",
#     "first_name": "John",
#     "last_name": "Doe", 
#     "profile_picture": "https://backend.buildmycv.in/media/profile_pics/user_15.jpg"
# }
# ```

# **Response Fields:**
# - `id`: User's unique identifier
# - `email`: User's email (null if registered with phone)
# - `phone`: User's phone (null if registered with email)
# - `first_name`: Updated first name
# - `last_name`: Updated last name
# - `profile_picture`: URL to uploaded image or null if removed

# **Features:**
# - ✅ No verification required - direct updates
# - ✅ Partial updates supported (update only specific fields)
# - ✅ Automatic file cleanup for profile pictures
# - ✅ Supports both JSON and multipart form data
# - ✅ File upload with binary data support
# - ✅ Option to remove existing profile picture
# - ✅ All user sessions remain active after update

# **Authentication:** Required - User must be logged in

# **HTTP Methods:** GET, POST, PATCH, PUT

# **Error Responses:**
# - `400`: Invalid data, unsupported file format, or file too large
# - `401`: Authentication required
# - `413`: File too large
# - `415`: Unsupported media type

# **Note:** Email and phone fields are read-only in this endpoint. Use the email/phone update verification APIs to change contact information.
# """



# RECENT_ACTIVITY_LIST_DESCRIPTION = """
# **Description:**
# This endpoint retrieves the recent session data of the authenticated user, ordered by the session start time in descending order.

# **Response:**
# The API returns a list of session details, including information about each session's start time, end time, and the user associated with the session.

# **Note:**
# - The user must be authenticated to access this endpoint.
# """


# USER_REGISTRATION_DESCRIPTION = {
#     "description": "User registration API. This endpoint should be used to allow new registration.",
#     "request": {
#         "multipart/form-data": {
#             "type": "object",
#             "properties": {
#                 "token": {
#                     "type": "string",
#                     "description": "Authorization token found after verifying email or phone number",
#                 },
#                 "first_name": {"type": "string"},
#                 "last_name": {"type": "string"},
#                 "email": {"type": "string"},
#                 "phone": {"type": "string"},
#                 "password": {"type": "string"},
#                 "confirm_password": {"type": "string"},
#             },
#             "required": [
#                 "token",
#                 "first_name",
#                 "last_name",
#                 "password",
#                 "confirm_password",
#             ],
#         },
#     },
# }


# PERSONAL_INFO_CREATE_DESCRIPTION = {
#     "description": "Update personal information of the authenticated user.",
#     "request": {
#         "multipart/form-data": {
#             "type": "object",
#             "properties": {
#                 "first_name": {"type": "string"},
#                 "last_name": {"type": "string"},
#                 "designation": {"type": "string"},
#                 "links": {"type": "object", "items": {"type": "string"}},
#                 "profile_picture": {"type": "string", "format": "binary"},
#                 "cover_picture": {"type": "string", "format": "binary"},
#             },
#         },
#     },
# }


# PERSONAL_INFO_LIST_DESCRIPTION = {
#     "description": "Retrieve personal information of the authenticated user.",
# }

# PERSONAL_INFO_UPDATE_DESCRIPTION = {
#     "description": "Update personal information of the authenticated user. Direct update without verification required.",
#     "request": {
#         "multipart/form-data": {
#             "type": "object",
#             "properties": {
#                 "first_name": {"type": "string", "description": "User's first name"},
#                 "last_name": {"type": "string", "description": "User's last name"},
#                 "designation": {"type": "string", "description": "User's job title or designation"},
#                 "links": {"type": "object", "items": {"type": "string"}, "description": "Social media links or other URLs"},
#                 "profile_picture": {"type": "string", "format": "binary", "description": "Profile picture file upload"},
#                 "cover_picture": {"type": "string", "format": "binary", "description": "Cover picture file upload"},
#             },
#         },
#     },
# }



# PASSWORD_RESET_SEND_OTP_DESCRIPTION = "Sends a 6-digit OTP to the provided email or phone for password reset. Requires a registered email or phone number."
# PASSWORD_RESET_VERIFY_OTP_DESCRIPTION = "Verifies the OTP sent for password reset and returns a temporary token for resetting the password."
# PASSWORD_RESET_DESCRIPTION = "Resets the user's password using a valid temporary token. Requires the new password and confirmation."


# RESEND_EMAIL_OTP_DESCRIPTION = """
# **Description:**
# This endpoint resends an OTP for email verification.

# **Request Body Parameters:**
# - `email` (string): The email address of the user.

# **Response:**
# The API resends the OTP to the provided email address.
# """

# RESEND_PHONE_OTP_DESCRIPTION = """
# **Description:**
# This endpoint resends an OTP for phone verification.

# **Request Body Parameters:**
# - `phone` (string): The phone number of the user.

# **Response:**
# The API resends the OTP to the provided phone number.
# """

# RESEND_PASSWORD_RESET_OTP_DESCRIPTION = """
# **Description:**
# This endpoint resends an OTP for password reset via email or phone.

# **Request Body Parameters:**
# - `email` (string, optional): The email address of the user.
# - `phone` (string, optional): The phone number of the user.

# **Response:**
# The API resends the OTP to the provided email address or phone number.
# """

# # Profile Update API Descriptions
# UPDATE_EMAIL_REQUEST_DESCRIPTION = """
# **Step 1** - Send OTP for Contact Update (Auto-detects Email/Phone)

# **Description:**
# This endpoint initiates the contact update process by sending an OTP. The system automatically determines whether to update email or phone based on how you originally registered.

# **Smart Detection:**
# - **Email Users**: If you registered with email → Only email updates allowed
# - **Phone Users**: If you registered with phone → Only phone updates allowed

# **Request Body Parameters (Email Users):**
# - `email` (string): The new email address where OTP will be sent.

# **Request Body Parameters (Phone Users):**
# - `phone` (string): The new phone number where OTP will be sent.

# **Response:**
# The API sends a 6-digit OTP to the provided contact with 5-minute expiry.

# **Example for Email Users:**
# ```json
# {
#     "email": "newemail@example.com"
# }
# ```

# **Example for Phone Users:**
# ```json
# {
#     "phone": "+1234567890"
# }
# ```

# **Note:**
# - User must be authenticated to access this endpoint.
# - The contact will be validated to ensure it's not already in use by another user.
# - System automatically detects if you should update email or phone based on registration method.
# """

# UPDATE_EMAIL_VERIFY_DESCRIPTION = """
# **Step 2** - Verify OTP and Get Token (Auto-detects Email/Phone)

# **Description:**
# This endpoint verifies the OTP received and returns a temporary token for contact update in Step 3. System automatically detects your registration method.

# **Request Body Parameters (Email Users):**
# - `email` (string): The email address (same as Step 1)
# - `otp` (string): 6-digit OTP code received via email

# **Request Body Parameters (Phone Users):**
# - `phone` (string): The phone number (same as Step 1)  
# - `otp` (string): 6-digit OTP code received via SMS

# **Response:**
# Returns a temporary token that can be used in Step 3 to update the contact.

# **Example for Email Users:**
# ```json
# {
#     "email": "newemail@example.com",
#     "otp": "123456"
# }
# ```

# **Example for Phone Users:**
# ```json
# {
#     "phone": "+1234567890",
#     "otp": "123456"
# }
# ```

# **Note:**
# - User must be authenticated to access this endpoint.
# - Token expires in 10 minutes after OTP verification.
# - Use the token from this response in Step 3 to update your contact.
# - System automatically detects if you're verifying email or phone based on registration method.
# """

# UPDATE_PROFILE_WITH_TOKEN_DESCRIPTION = """
# **Step 3: Update Contact with Verification Token (Auto-detects Email/Phone)**

# **Description:**
# Complete the contact update process using the verification token from Step 2.
# System automatically detects whether to update email or phone based on your registration method.

# **Content-Type:** `application/json`

# **Required Parameters (Email Users):**
# - `token` (string): Verification token obtained from Step 2 (valid for 10 minutes)
# - `email` (string): New email address to update to (final email destination)

# **Required Parameters (Phone Users):**
# - `token` (string): Verification token obtained from Step 2 (valid for 10 minutes)
# - `phone` (string): New phone number to update to (final phone destination)

# **Field Details:**
# - **Email/Phone**: Can be different from Step 1 - this is your final desired contact
# - **Token**: Must be the valid token received from Step 2

# **Example Request (Email Users):**
# ```json
# POST /api/auth/profile/update-email/update
# Content-Type: application/json

# {
#     "token": "abc123xyz...",
#     "email": "newemail@example.com"
# }
# ```

# **Example Request (Phone Users):**
# ```json
# POST /api/auth/profile/update-email/update
# Content-Type: application/json

# {
#     "token": "abc123xyz...",
#     "phone": "+1234567890"
# }
# ```

# **Success Response (Email Users):**
# ```json
# {
#     "message": "Email updated successfully.",
#     "user": {
#         "id": 123,
#         "email": "newemail@example.com",
#         "first_name": "John",
#         "profile_picture": "https://example.com/media/profile_pics/user_123.jpg"
#     }
# }
# ```

# **Success Response (Phone Users):**
# ```json
# {
#     "message": "Phone number updated successfully.",
#     "user": {
#         "id": 123,
#         "phone": "+1234567890",
#         "first_name": "John",
#         "profile_picture": "https://example.com/media/profile_pics/user_123.jpg"
#     }
# }
# ```

# **Security & Validation:**
# - Authentication required
# - Token expires in 10 minutes
# - New contact validated for uniqueness
# - All sessions remain active after update
# - System automatically detects email vs phone update

# **Error Responses:**
# - `400`: Invalid/expired token, contact already taken, wrong contact type
# - `401`: Authentication required

# **Note:**
# - For updating first name and profile picture, use the `PATCH /api/auth/profile/` endpoint
# - This endpoint handles both email and phone updates based on registration method
# """

# UPDATE_PASSWORD_DESCRIPTION = """
# **Description:**
# This endpoint updates the user's password after verifying the current password.

# **Request Body Parameters:**
# - `current_password` (string): The user's current password
# - `new_password` (string): The new password
# - `confirm_new_password` (string): Confirmation of the new password

# **Response:**
# The API updates the password and ends all active sessions for security.

# **Note:**
# - User must be authenticated to access this endpoint.
# - New password must be different from current password.
# - All active sessions will be terminated after password change.
# """

# # Account Deletion API Descriptions
# DELETE_ACCOUNT_REASON_DESCRIPTION = """
# **Step 1** - Collect Deletion Reason

# **Description:**
# This endpoint collects the user's reason for account deletion and provides verification options for the next step.

# **Request Body Parameters:**
# - `reason` (string): Reason for deletion (options: no_longer_need, privacy_concerns, found_alternative, too_complicated, poor_performance, lack_of_features, cost_concerns, other)
# - `additional_feedback` (string, optional): Additional feedback (max 500 characters)

# **Response:**
# The API stores the deletion reason and returns two verification options:
# - Option 1: Phone + Current Password
# - Option 2: Email/Google verification

# **Note:**
# - User must be authenticated to access this endpoint.
# - User can choose between two verification methods in Step 2.
# """

# DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION = """
# **Step 2 - Option 1** - Delete Account with Phone + Password

# **Description:**
# This endpoint deletes the user account using phone number and current password verification.

# **Request Body Parameters:**
# - `phone` (string): User's phone number (must match account)
# - `current_password` (string): User's current password

# **Response:**
# The API verifies the phone and password, then permanently deletes the account with anonymization.

# **Note:**
# - User must be authenticated to access this endpoint.
# - Phone number must match the one associated with the account.
# - Current password must be correct.
# - Account deletion is irreversible.
# """

# DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION = """
# **Step 2 - Option 2** - Delete Account with Email/Google

# **Description:**
# This endpoint deletes the user account using either Google verification or email + password verification.

# **Request Body Parameters:**
# - `verification_method` (string): Choose 'google' or 'email_password'

# **For Google verification:**
# - `google_token` (string): Google ID token for verification

# **For Email + Password verification:**
# - `email` (string): User's email address (must match account)
# - `current_password` (string): User's current password

# **Response:**
# The API verifies the chosen method and permanently deletes the account with anonymization.

# **Note:**
# - User must be authenticated to access this endpoint.
# - For email verification, email must match the account and password must be correct.
# - For Google verification, token must be valid and email must match.
# - Account deletion is irreversible.
# """

# # Profile Update API Descriptions
# UPDATE_NAME_DESCRIPTION = """
# **Description:**
# This endpoint updates the user's first name and/or last name.

# **Request Body Parameters:**
# - `first_name` (string, optional): New first name
# - `last_name` (string, optional): New last name

# **Response:**
# The API updates the name(s) and returns the updated user information.

# **Note:**
# - User must be authenticated to access this endpoint.
# - At least one of first_name or last_name must be provided.
# - Empty strings are allowed to clear the name fields.
# """


# UPDATE_NAME_DESCRIPTION = """
# **Update User Name (PATCH)**

# **Description:**
# This endpoint allows authenticated users to update their first name and/or last name separately without any verification process.

# **Content-Type:** `application/json`

# **Request Parameters:**

# **first_name** *(string, optional)*
# - User's first name
# - Can be updated directly without verification  
# - Set to empty string to clear
# - Maximum length: 150 characters

# **last_name** *(string, optional)*
# - User's last name
# - Can be updated directly without verification
# - Set to empty string to clear
# - Maximum length: 150 characters

# **Validation:**
# - At least one field (first_name or last_name) must be provided
# - Both fields are optional but cannot both be empty/missing

# **Example Request:**
# ```json
# PATCH /api/auth/profile/update-name
# Content-Type: application/json

# {
#     "first_name": "John",
#     "last_name": "Doe"
# }
# ```

# **Example Request (Update Only First Name):**
# ```json
# PATCH /api/auth/profile/update-name
# Content-Type: application/json

# {
#     "first_name": "John"
# }
# ```

# **Example Request (Clear Last Name):**
# ```json
# PATCH /api/auth/profile/update-name
# Content-Type: application/json

# {
#     "first_name": "John",
#     "last_name": ""
# }
# ```

# **Success Response:**
# ```json
# {
#     "message": "Name updated successfully.",
#     "user": {
#         "id": 123,
#         "first_name": "John",
#         "last_name": "Doe",
#         "email": "john@example.com",
#         "phone": null,
#         "profile_picture": "https://backend.buildmycv.in/media/profile_pics/user_123.jpg"
#     }
# }
# ```

# **Response Fields:**
# - `id`: User's unique identifier
# - `first_name`: Updated first name
# - `last_name`: Updated last name  
# - `email`: User's email (null if registered with phone)
# - `phone`: User's phone (null if registered with email)
# - `profile_picture`: Current profile picture URL or null

# **Features:**
# - ✅ No verification required - direct updates
# - ✅ Partial updates supported (update only first_name OR last_name)
# - ✅ Field clearing with empty strings
# - ✅ JSON-only content type for simple updates
# - ✅ All user sessions remain active after update
# - ✅ Separate from profile picture updates

# **Authentication:** Required - User must be logged in

# **HTTP Method:** PATCH

# **Error Responses:**
# - `400`: Validation error (no fields provided or invalid data)
# - `401`: Authentication required

# **Note:** This API is specifically for name updates only. Use `/api/auth/profile/update-picture` for profile picture changes.
# """


# UPDATE_PROFILE_PICTURE_DESCRIPTION = """
# **Update Profile Picture (PATCH)**

# **Description:**
# This endpoint allows authenticated users to upload, update, or remove their profile picture separately without any verification process.

# **Content-Type:** `multipart/form-data` (for file uploads) or `application/json` (to remove picture)

# **Request Parameters:**

# **profile_picture** *(file, optional)*
# - Profile picture file upload
# - **Format:** `string($binary)`
# - **File Types:** JPG, JPEG, PNG, GIF, BMP, WEBP
# - **Max Size:** Typically 5MB (check server settings)
# - **Special Options:**
#   - Upload new image file to update existing picture
#   - Send empty value or null to remove current picture
#   - Old picture is automatically cleaned up when new one is uploaded

# **Example Request (Upload New Picture):**
# ```
# PATCH /api/auth/profile/update-picture
# Content-Type: multipart/form-data

# profile_picture: [Choose file] (Binary file upload)
# ```

# **Example Request (Remove Picture):**
# ```json
# PATCH /api/auth/profile/update-picture
# Content-Type: application/json

# {
#     "profile_picture": null
# }
# ```

# **Success Response:**
# ```json
# {
#     "message": "Profile picture updated successfully.",
#     "user": {
#         "id": 123,
#         "first_name": "John",
#         "last_name": "Doe", 
#         "email": "john@example.com",
#         "phone": null,
#         "profile_picture": "https://backend.buildmycv.in/media/profile_pics/user_123.jpg"
#     }
# }
# ```

# **Response Fields:**
# - `id`: User's unique identifier
# - `first_name`: User's first name
# - `last_name`: User's last name
# - `email`: User's email (null if registered with phone)
# - `phone`: User's phone (null if registered with email)  
# - `profile_picture`: URL to uploaded image or null if removed

# **Features:**
# - ✅ No verification required - direct updates
# - ✅ File upload with binary data support
# - ✅ Automatic file cleanup for old pictures
# - ✅ Option to remove existing profile picture
# - ✅ Supports both multipart form data and JSON
# - ✅ Image format validation
# - ✅ File size validation
# - ✅ All user sessions remain active after update
# - ✅ Separate from name updates

# **Authentication:** Required - User must be logged in

# **HTTP Method:** PATCH

# **Error Responses:**
# - `400`: Invalid file format, file too large, or validation error
# - `401`: Authentication required
# - `413`: File too large
# - `415`: Unsupported media type

# **File Upload Interface:**
# When using `multipart/form-data`, the Swagger UI will show:
# ```
# profile_picture     Profile picture file upload
# string($binary)     [Choose file] No file chosen
# ```

# **Note:** This API is specifically for profile picture updates only. Use `/api/auth/profile/update-name` for name changes.
# """





# authentication/api_descriptions.py
from datetime import timedelta
from django.utils import timezone


# Base Login Params
BaseLoginParams = {
    "browserInfo": {
        "type": "string",
        "description": "Information about the user's browser.",
    },
    "ipAddress": {
        "type": "string",
        "description": "The IP address of the user.",
    },
    "osInfo": {
        "type": "string",
        "description": "Information about the user's operating system.",
    },
    "timezone": {
        "type": "string",
        "description": "The user's timezone.",
    },
    "location": {
        "type": "object",
        "description": "The user's location.",
        "default": {},
    },
    "deviceId": {
        "type": "string",
        "description": "The user's device's unique ID.",
    },
}


# =====================================================
# JWT / Login
# =====================================================

CUSTOM_JWT_LOGIN_DESCRIPTION = {
    "description": """
    **Description:**
    This endpoint authenticates a user and issues JSON Web Tokens (JWT) for access and refresh.

    **Required Fields:**
    - `email` (string): The email address of the user. (Either email or phone is required)
    - `phone` (string): The phone number of the user. (Either email or phone is required)
    - `password` (string): The password of the user.

    **Optional Fields:**
    - `browserInfo` (string): Information about the user's browser.
    - `ipAddress` (string): The IP address of the user.
    - `osInfo` (string): Information about the user's operating system.
    - `timezone` (string): The user's timezone.
    - `location` (string): The user's location.
    - `deviceId` (string): The user's device's unique ID.

    **Response:**
    On successful authentication, the API returns an access token and a refresh token.
    """,
    "tags": ["Authentication"],
}


# Google Login API
GoogleLoginAPIView_POST = {
    "description": """
    **Description:** Authenticate using Google access_token and get JWT.

    **Required Fields:**
    - `access_token` (string): Google ID token.
    - `platform` (string): Platform of user (web, android, ios)

    **Optional Fields:**
    - browserInfo, ipAddress, osInfo, timezone, location, deviceId
    """,
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "access_token": {"type": "string", "description": "Google ID token of the user."},
                "platform": {"type": "string", "description": "Platform of the user.", "default": "web"},
                **BaseLoginParams,
            },
            "required": ["access_token"],
        }
    },
    "tags": ["Social Login"],
}


# Facebook Login API
FacebookLoginAPIView_POST = {
    "description": "Authenticate using Facebook token and get JWT.",
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "access_token": {"type": "string", "description": "Facebook access token."},
                **BaseLoginParams,
            },
            "required": ["access_token"],
        }
    },
    "tags": ["Social Login"],
}


# Linkedin Login API
LinkedinLoginAPIView_POST = {
    "description": "Authenticate using LinkedIn token and get JWT.",
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "access_token": {"type": "string", "description": "LinkedIn access token."},
                **BaseLoginParams,
            },
            "required": ["access_token"],
        }
    },
    "tags": ["Social Login"],
}


# =====================================================
# Logout
# =====================================================

CUSTOM_LOGOUT_DESCRIPTION = {
    "description": """
    **Description:**
    Logs out the authenticated user by ending their session (Blacklists Refresh Token).

    **Response:**
    On successful logout, the API confirms the session has been ended.

    **Note:**
    - The user must be authenticated to access this endpoint.
    """,
    "tags": ["Authentication"],
}


# =====================================================
# Token
# =====================================================

TOKEN_VERIFY_DESCRIPTION = {
    "description": "Verify validity of access token.",
    "tags": ["Authentication"],
}

TOKEN_REFRESH_DESCRIPTION = {
    "description": "Refresh expired access token using valid refresh token.",
    "tags": ["Authentication"],
}


# =====================================================
# OTP
# =====================================================

GENERATE_EMAIL_OTP_DESCRIPTION = {
    "description": "Generate and send a 6-digit OTP to the provided email address.",
    "tags": ["OTP Verification"],
}

GENERATE_PHONE_OTP_DESCRIPTION = {
    "description": "Generate and send a 6-digit OTP to the provided phone number.",
    "tags": ["OTP Verification"],
}

VERIFY_OTP_DESCRIPTION = {
    "description": """
    Verify OTP for email or phone.
    Returns a temporary token for use in registration or password reset.
    """,
    "tags": ["OTP Verification"],
}

RESEND_EMAIL_OTP_DESCRIPTION = {
    "description": "Resend OTP for email verification.",
    "tags": ["OTP Verification"],
}

RESEND_PHONE_OTP_DESCRIPTION = {
    "description": "Resend OTP for phone verification.",
    "tags": ["OTP Verification"],
}

RESEND_PASSWORD_RESET_OTP_DESCRIPTION = {
    "description": "Resend OTP for password reset.",
    "tags": ["OTP Verification"],
}


# =====================================================
# User Registration
# =====================================================

USER_REGISTRATION_DESCRIPTION = {
    "description": """
    User registration endpoint.
    Requires a valid verification token obtained from OTP verification.
    """,
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "token": {"type": "string", "description": "Verification token from OTP step"},
                "first_name": {"type": "string"},
                "last_name": {"type": "string"},
                "email": {"type": "string"},
                "phone": {"type": "string"},
                "password": {"type": "string"},
                "confirm_password": {"type": "string"},
            },
            "required": ["token", "password"],
        }
    },
    "tags": ["Registration"],
}


# =====================================================
# Profile
# =====================================================

PROFILE_LIST_DESCRIPTION = {
    "description": "Retrieve authenticated user's profile details.",
    "tags": ["User Profile"],
}

PROFILE_UPDATE_DESCRIPTION = {
    "description": """
    Update authenticated user's profile directly.
    Supports multipart/form-data for file uploads (profile picture).
    """,
    "tags": ["User Profile"],
}

RECENT_ACTIVITY_LIST_DESCRIPTION = {
    "description": """
    Retrieve recent session data of authenticated user.
    Includes device count and first login timestamp.
    """,
    "tags": ["User Profile"],
}


# =====================================================
# Password
# =====================================================

PASSWORD_RESET_SEND_OTP_DESCRIPTION = {
    "description": "Send OTP for password reset via email or phone.",
    "tags": ["Password Management"],
}

PASSWORD_RESET_VERIFY_OTP_DESCRIPTION = {
    "description": """
    Verify OTP for password reset.
    Returns a temporary token to use in the password reset step.
    """,
    "tags": ["Password Management"],
}

PASSWORD_RESET_DESCRIPTION = {
    "description": "Reset password using a valid temporary token.",
    "tags": ["Password Management"],
}

UPDATE_PASSWORD_DESCRIPTION = {
    "description": """
    Update user's password after verifying current password.

    **Required Fields:**
    - `current_password` (string): Current password
    - `new_password` (string): New password
    - `confirm_new_password` (string): Confirm new password

    All active sessions will be terminated after password change.
    """,
    "tags": ["Password Management"],
}


# =====================================================
# Profile Update - Name & Picture
# =====================================================

UPDATE_NAME_DESCRIPTION = {
    "description": """
    **Update User Name (PATCH)**

    **Description:**
    This endpoint allows authenticated users to update their first name and/or last name separately without any verification process.

    **Content-Type:** `application/json`

    **Request Parameters:**

    **first_name** *(string, optional)*
    - User's first name
    - Can be updated directly without verification  
    - Set to empty string to clear
    - Maximum length: 150 characters

    **last_name** *(string, optional)*
    - User's last name
    - Can be updated directly without verification
    - Set to empty string to clear
    - Maximum length: 150 characters

    **Validation:**
    - At least one field (first_name or last_name) must be provided
    - Both fields are optional but cannot both be empty/missing

    **Example Request:**
    ```json
    PATCH /api/auth/profile/update-name
    Content-Type: application/json

    {
        "first_name": "John",
        "last_name": "Doe"
    }
    ```

    **Example Request (Update Only First Name):**
    ```json
    PATCH /api/auth/profile/update-name
    Content-Type: application/json

    {
        "first_name": "John"
    }
    ```

    **Example Request (Clear Last Name):**
    ```json
    PATCH /api/auth/profile/update-name
    Content-Type: application/json

    {
        "first_name": "John",
        "last_name": ""
    }
    ```

    **Features:**
    - ✅ No verification required - direct updates
    - ✅ Partial updates supported (update only first_name OR last_name)
    - ✅ Field clearing with empty strings
    - ✅ JSON-only content type for simple updates
    - ✅ All user sessions remain active after update
    - ✅ Separate from profile picture updates

    **Authentication:** Required - User must be logged in

    **HTTP Method:** PATCH

    **Error Responses:**
    - `400`: Validation error (no fields provided or invalid data)
    - `401`: Authentication required

    **Note:** This API is specifically for name updates only. Use `/api/auth/profile/update-picture` for profile picture changes.
    """,
    "tags": ["User Profile"],
}


UPDATE_PROFILE_PICTURE_DESCRIPTION = {
    "description": """
    **Update Profile Picture (PATCH)**

    **Description:**
    This endpoint allows authenticated users to upload, update, or remove their profile picture separately without any verification process.

    **Content-Type:** `multipart/form-data` (for file uploads) or `application/json` (to remove picture)

    **Request Parameters:**

    **profile_picture** *(file, optional)*
    - Profile picture file upload
    - **Format:** `string($binary)`
    - **File Types:** JPG, JPEG, PNG, GIF, BMP, WEBP
    - **Max Size:** Typically 5MB (check server settings)
    - **Special Options:**
      - Upload new image file to update existing picture
      - Send empty value or null to remove current picture
      - Old picture is automatically cleaned up when new one is uploaded

    **Example Request (Upload New Picture):**
    ```
    PATCH /api/auth/profile/update-picture
    Content-Type: multipart/form-data

    profile_picture: [Choose file] (Binary file upload)
    ```

    **Example Request (Remove Picture):**
    ```json
    PATCH /api/auth/profile/update-picture
    Content-Type: application/json

    {
        "profile_picture": null
    }
    ```

    **Features:**
    - ✅ No verification required - direct updates
    - ✅ File upload with binary data support
    - ✅ Automatic file cleanup for old pictures
    - ✅ Option to remove existing profile picture
    - ✅ Supports both multipart form data and JSON
    - ✅ Image format validation
    - ✅ File size validation
    - ✅ All user sessions remain active after update
    - ✅ Separate from name updates

    **Authentication:** Required - User must be logged in

    **HTTP Method:** PATCH

    **Error Responses:**
    - `400`: Invalid file format, file too large, or validation error
    - `401`: Authentication required
    - `413`: File too large
    - `415`: Unsupported media type

    **Note:** This API is specifically for profile picture updates only. Use `/api/auth/profile/update-name` for name changes.
    """,
    "tags": ["User Profile"],
}


# =====================================================
# Contact Update (Email/Phone)
# =====================================================

UPDATE_EMAIL_REQUEST_DESCRIPTION = {
    "description": """
    **Step 1 of Email/Phone Update: Request OTP**

    Send an OTP to the new email or phone number you want to update to.

    **Required Fields:**
    - `email` OR `phone` (string): The new contact information

    **Note:** You must verify the new contact before it can be saved to your account.
    """,
    "tags": ["Contact Update"],
}

UPDATE_EMAIL_VERIFY_DESCRIPTION = {
    "description": """
    **Step 2 of Email/Phone Update: Verify OTP**

    Verify the OTP sent to your new email/phone and receive a temporary token.

    **Required Fields:**
    - `otp` (string): The 6-digit OTP
    - `email` OR `phone` (string): The new contact you're verifying

    **Response:**
    Returns a temporary token valid for 10 minutes to use in Step 3.
    """,
    "tags": ["Contact Update"],
}

UPDATE_PROFILE_WITH_TOKEN_DESCRIPTION = {
    "description": """
    **Step 3 of Email/Phone Update: Finalize Update**

    Use the token from Step 2 to finalize the contact update.

    **Required Fields:**
    - `token` (string): The temporary token from Step 2
    - `new_email` OR `new_phone` (string): The new contact to save

    **Note:** The token expires in 10 minutes.
    """,
    "tags": ["Contact Update"],
}


# =====================================================
# Account Deletion
# =====================================================

DELETE_ACCOUNT_REASON_DESCRIPTION = {
    "description": """
    Submit a reason for account deletion.
    This is optional but helps us improve our service.
    """,
    "tags": ["Account Settings"],
}

DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION = {
    "description": """
    **Delete Account (Option 1: Phone + Password)**
    Permanently delete your account using phone number and password verification.
    """,
    "tags": ["Account Settings"],
}

DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION = {
    "description": """
    **Delete Account (Option 2: Email/Google)**
    Permanently delete your account using email verification or Google Login.
    """,
    "tags": ["Account Settings"],
}
