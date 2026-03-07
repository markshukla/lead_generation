import os    
from core.validations import CustomValidationError
import logging
logger = logging.getLogger(__name__)


def validate_confirm_password(data):
    """
    Validates that the 'password' and 'confirm_password' fields in the input data match.

    Args:
        data (dict): A dictionary containing the fields 'password' and 'confirm_password'.

    Raises:
        CustomValidationError: If the 'password' and 'confirm_password' fields do not match.

    Returns:
        dict: The input data with the 'confirm_password' field removed if validation passes.
    
    Notes:
        - This function is typically used in serializers or forms where both 'password'
          and 'confirm_password' fields are provided to ensure they match before processing.
        - The 'confirm_password' field is removed from the data to prevent storing it or
          further processing.
    """
    
    if data.get("password") != data.get("confirm_password"):
        raise CustomValidationError(
            {"message": "Password and Confirm Password do not match."}
        )
    data.pop("confirm_password", None)
    return data



# -----------------------
# VALIDATORS
# -----------------------

def validate_email_or_phone_exist(data: dict) -> dict:
    """
    Ensures either email or phone is provided (but not both).
    """
    email = data.get("email")
    phone = data.get("phone")

    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone is required."})

    if email and phone:
        raise CustomValidationError({"message": "Provide only one of email or phone."})

    return data


# -----------------------
# FILE HELPERS
# -----------------------

def safe_delete_file(file_field) -> None:
    """
    Delete a stored file safely (local/S3/etc).
    """
    name = getattr(file_field, "name", None)
    if not name:
        return

    try:
        file_field.storage.delete(name)
    except Exception:
        # keeps traceback for debugging
        logger.exception("File delete failed for %s", name)


def handle_file_field_update(instance, field_name: str, validated_data: dict) -> None:
    """
    Generic handler for FileField/ImageField updates.

    Behavior:
    - If field not present in request: do nothing.
    - If field is present and value is None: delete old file and clear field.
    - If field is present and value is a new file: delete old file (if different) and set new.
    """
    if field_name not in validated_data:
        return

    old_file = getattr(instance, field_name, None)
    new_file = validated_data.get(field_name)  

    old_name = getattr(old_file, "name", None)
    new_name = getattr(new_file, "name", None)

    # delete old only if it exists and is different from new
    if old_name and old_name != new_name:
        safe_delete_file(old_file)

    setattr(instance, field_name, new_file)
