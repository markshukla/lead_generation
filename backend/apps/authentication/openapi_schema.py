"""OpenAPI field fragments shared across authentication API descriptions."""

from core.openapi_schema import (
    FORMAT_EMAIL,
    FORMAT_PASSWORD,
    openapi_binary_property,
    openapi_string_property,
)

USER_FIRST_NAME_PROPERTY = openapi_string_property("User's first name.")
USER_LAST_NAME_PROPERTY = openapi_string_property("User's last name.")
USER_EMAIL_PROPERTY = openapi_string_property("User's email.", fmt=FORMAT_EMAIL)
USER_PHONE_PROPERTY = openapi_string_property("User's phone.")
USER_PASSWORD_PROPERTY = openapi_string_property("User's password.", fmt=FORMAT_PASSWORD)
USER_CONFIRM_PASSWORD_PROPERTY = openapi_string_property("Confirm password.", fmt=FORMAT_PASSWORD)
USER_DESIGNATION_PROPERTY = openapi_string_property("User's designation or title.")
USER_OTP_TOKEN_PROPERTY = openapi_string_property("Verified OTP token.")
PROFILE_PICTURE_PROPERTY = openapi_binary_property("Profile picture upload (optional).")

USER_PROFILE_WRITE_PROPERTIES = {
    "first_name": USER_FIRST_NAME_PROPERTY,
    "last_name": USER_LAST_NAME_PROPERTY,
    "designation": USER_DESIGNATION_PROPERTY,
    "profile_picture": PROFILE_PICTURE_PROPERTY,
}

USER_REGISTRATION_PROPERTIES = {
    "first_name": USER_FIRST_NAME_PROPERTY,
    "last_name": USER_LAST_NAME_PROPERTY,
    "email": USER_EMAIL_PROPERTY,
    "phone": USER_PHONE_PROPERTY,
    "password": USER_PASSWORD_PROPERTY,
    "confirm_password": USER_CONFIRM_PASSWORD_PROPERTY,
    "designation": USER_DESIGNATION_PROPERTY,
    "token": USER_OTP_TOKEN_PROPERTY,
    "profile_picture": PROFILE_PICTURE_PROPERTY,
}
