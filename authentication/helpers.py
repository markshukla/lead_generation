import os    
from core.validations import CustomValidationError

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
    data.pop("confirm_password")
    return data

def validate_email_or_phone_exist(data):
    email = data.get("email")
    phone = data.get("phone")

    # Ensure either email or phone is provided, but not both
    if not email and not phone:
        raise CustomValidationError({"message": "Either email or phone must be provided."})
    if email and phone:
        raise CustomValidationError(
            {"message": "Provide only one of email or phone, not both."}
        )

    return data

# Utility function to safely delete a file
def safe_delete_file(file_field):
    """
    Safely delete a file from storage if it exists.
    Works with both local and remote storage backends.
    """
    if file_field and file_field.name:
        try:
            file_field.storage.delete(file_field.name)
        except Exception:
            pass  # You can log the error if needed
        
def handle_file_field_update(instance, field_name, validated_data):
    """
    Handle updating a file field: if the field is in validated_data and set to null,
    delete the existing file and clear the field.
    
    Args:
        instance: The model instance (e.g., User).
        field_name: The name of the file field (e.g., 'profile_picture').
        validated_data: The validated data from the serializer.
    """
    if field_name in validated_data and validated_data[field_name] is None:
        file_field = getattr(instance, field_name)
        safe_delete_file(file_field)
        setattr(instance, field_name, None)

