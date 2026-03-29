
# =====================================================
# =====================================================
# COMMON TAGS
# =====================================================
from apps.authentication import serializers

TAG_AUTH = ["Authentication"]
TAG_SSO = ["Social Login"]
TAG_OTP = ["OTP"]
TAG_PROFILE = ["Profile"]
TAG_PASSWORD = ["Password"]
TAG_ACCOUNT = ["Account"]


# =====================================================
# AUTH / JWT
# =====================================================

CUSTOM_JWT_LOGIN_DESCRIPTION = {
    "summary": "Login with email or phone",
    "description": (
        "Authenticate user using **email or phone + password**.\n\n"
        "Returns access token, refresh token, and user profile data."
    ),
    "tags": TAG_AUTH,
}

CUSTOM_LOGOUT_DESCRIPTION = {
    "summary": "Logout current user",
    "description": (
        "Logs out the authenticated user by ending all active sessions.\n\n"
        "Blacklists the provided refresh token so it cannot be used again."
    ),
    "tags": TAG_AUTH,
    "request": {
        "application/json": {
            "type": "object",
            "properties": {
                "refresh": {
                    "type": "string",
                    "description": "The refresh token to blacklist."
                }
            },
            "required": ["refresh"],
        }
    }
}

TOKEN_VERIFY_DESCRIPTION = {
    "summary": "Verify access token",
    "description": "Verify whether the provided JWT access token is valid.",
    "tags": TAG_AUTH,
}

TOKEN_REFRESH_DESCRIPTION = {
    "summary": "Refresh access token",
    "description": (
        "Generate a new access token using refresh token.\n\n"
        "Also extends the active session expiry (best effort)."
    ),
    "tags": TAG_AUTH,
}


# =====================================================
# SOCIAL LOGIN
# =====================================================

GOOGLE_LOGIN_DESCRIPTION = {
    "summary": "Google login",
    "description": (
        "Login or register user using **Google OAuth token**.\n\n"
        "If user does not exist, a new account is created automatically."
    ),
    "tags": TAG_SSO,
}

FACEBOOK_LOGIN_DESCRIPTION = {
    "summary": "Facebook login",
    "description": "Login or register user using **Facebook access token**.",
    "tags": TAG_SSO,
}

LINKEDIN_LOGIN_DESCRIPTION = {
    "summary": "LinkedIn login",
    "description": "Login or register user using **LinkedIn OAuth token**.",
    "tags": TAG_SSO,
}


# =====================================================
# OTP
# =====================================================

GENERATE_EMAIL_OTP_DESCRIPTION = {
    "summary": "Send OTP to email",
    "description": (
        "Generate and send OTP to the provided email address.\n\n"
        "Used for registration, email verification, and password reset."
    ),
    "tags": TAG_OTP,
}

GENERATE_PHONE_OTP_DESCRIPTION = {
    "summary": "Send OTP to phone",
    "description": "Generate and send OTP to the provided phone number via SMS.",
    "tags": TAG_OTP,
}

VERIFY_OTP_DESCRIPTION = {
    "summary": "Verify OTP",
    "description": (
        "Verify OTP sent to email or phone.\n\n"
        "On success, may return a temporary token for the next step."
    ),
    "tags": TAG_OTP,
}

RESEND_EMAIL_OTP_DESCRIPTION = {
    "summary": "Resend email OTP",
    "description": "Resend OTP to email address.",
    "tags": TAG_OTP,
}

RESEND_PHONE_OTP_DESCRIPTION = {
    "summary": "Resend phone OTP",
    "description": "Resend OTP to phone number.",
    "tags": TAG_OTP,
}


# =====================================================
# REGISTRATION
# =====================================================

USER_REGISTRATION_DESCRIPTION = {
    "summary": "Register new user",
    "description": (
        "Create a new user account using verified email or phone.\n\n"
        "OTP verification must be completed before registration."
    ),
    "tags": TAG_AUTH,
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "first_name": {"type": "string", "description": "User's first name."},
                "last_name": {"type": "string", "description": "User's last name."},
                "email": {"type": "string", "format": "email", "description": "User's email."},
                "phone": {"type": "string", "description": "User's phone."},
                "password": {"type": "string", "format": "password", "description": "User's password."},
                "confirm_password": {"type": "string", "format": "password", "description": "Confirm password."},
                "designation": {"type": "string", "description": "User's designation or title."},
                "token": {"type": "string", "description": "Verified OTP token."},
                "profile_picture": {"type": "string", "format": "binary", "description": "Profile picture upload (optional)."},
            },
            "required": ["first_name", "last_name", "password", "confirm_password", "token"],
        }
    }
}


# =====================================================
# PROFILE
# =====================================================

PROFILE_LIST_DESCRIPTION = {
    "summary": "Get user profile",
    "description": "Retrieve authenticated user's profile information.",
    "tags": TAG_PROFILE,
}

PROFILE_UPDATE_DESCRIPTION = {
    "summary": "Update user profile",
    "description": "Update authenticated user's profile details (PUT/PATCH).",
    "tags": TAG_PROFILE,
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "first_name": {"type": "string", "description": "User's first name."},
                "last_name": {"type": "string", "description": "User's last name."},
                "designation": {"type": "string", "description": "User's designation or title."},
                "profile_picture": {"type": "string", "format": "binary", "description": "Profile picture upload (optional)."},
            },
            "required": [],
        }
    }
}

RECENT_ACTIVITY_DESCRIPTION = {
    "summary": "Recent activity",
    "description": (
        "List recent login sessions for the authenticated user.\n\n"
        "Response also includes distinct device count and first login timestamp."
    ),
    "tags": TAG_PROFILE,
}

UPDATE_NAME_DESCRIPTION = {
    "summary": "Update profile name",
    "description": "Update user's display name.",
    "tags": TAG_PROFILE,
}

UPDATE_PROFILE_PICTURE_DESCRIPTION = {
    "summary": "Update profile picture",
    "description": (
        "Upload or remove user's profile picture.\n\n"
        "Send null to remove existing image."
    ),
    "tags": TAG_PROFILE,
    "request": {
        "multipart/form-data": {
            "type": "object",
            "properties": {
                "profile_picture": {"type": "string", "format": "binary", "description": "Profile picture upload (optional)."},
            },
            "required": [],
        }
    }
}


# =====================================================
# PASSWORD (update/reset)
# =====================================================

UPDATE_PASSWORD_DESCRIPTION = {
    "summary": "Update password",
    "description": "Change password for authenticated user (requires current password).",
    "tags": TAG_PASSWORD,
}

PASSWORD_RESET_SEND_OTP_DESCRIPTION = {
    "summary": "Send password reset OTP",
    "description": "Send OTP to registered email or phone for password reset.",
    "tags": TAG_PASSWORD,
}

PASSWORD_RESET_VERIFY_OTP_DESCRIPTION = {
    "summary": "Verify password reset OTP",
    "description": "Verify OTP sent for password reset and return a temporary reset token.",
    "tags": TAG_PASSWORD,
}

PASSWORD_RESET_DESCRIPTION = {
    "summary": "Reset password",
    "description": "Reset account password using verified reset token.",
    "tags": TAG_PASSWORD,
}

RESEND_PASSWORD_RESET_OTP_DESCRIPTION = {
    "summary": "Resend password reset OTP",
    "description": "Resend OTP for password reset.",
    "tags": TAG_PASSWORD,
}


# =====================================================
# CONTACT UPDATE (EMAIL / PHONE)
# =====================================================

UPDATE_CONTACT_REQUEST_DESCRIPTION = {
    "summary": "Request contact update OTP",
    "description": "Step 1: Send OTP to new email or phone number for contact update.",
    "tags": TAG_PROFILE,
}

UPDATE_CONTACT_VERIFY_DESCRIPTION = {
    "summary": "Verify contact update OTP",
    "description": "Step 2: Verify OTP and receive temporary update token.",
    "tags": TAG_PROFILE,
}

UPDATE_CONTACT_WITH_TOKEN_DESCRIPTION = {
    "summary": "Update contact with token",
    "description": "Step 3: Consume token and update email or phone number.",
    "tags": TAG_PROFILE,
}


# =====================================================
# ACCOUNT DELETION
# =====================================================

DELETE_ACCOUNT_REASON_DESCRIPTION = {
    "summary": "Submit delete account reason",
    "description": "Step 1: Submit reason for account deletion.",
    "tags": TAG_ACCOUNT,
}

DELETE_ACCOUNT_PHONE_PASSWORD_DESCRIPTION = {
    "summary": "Delete account via phone + password",
    "description": "Delete account by verifying phone number and password.",
    "tags": TAG_ACCOUNT,
}

DELETE_ACCOUNT_EMAIL_GOOGLE_DESCRIPTION = {
    "summary": "Delete account via email / Google",
    "description": "Delete account using email or Google-authenticated account.",
    "tags": TAG_ACCOUNT,
}