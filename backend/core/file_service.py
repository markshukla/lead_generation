from django.db import transaction
from core.s3_helper import extract_s3_key, upload_attachment_to_s3

@transaction.atomic
def attachments_append(file, metadata_model, folder_prefix="attachments", extra_data=None):
    """
    Generic function to upload a file through the configured storage helper and
    save metadata to the database.
    
    Args:
        file: InMemoryUploadedFile / File object
        metadata_model: Django model to save metadata
        folder_prefix: str, base folder for stored attachments
        extra_data: dict, extra fields to save in DB
    
    Returns:
        instance of metadata_model
    """
   
    file_bytes = file.read()
    
    stored_path = upload_attachment_to_s3(
        file_bytes=file_bytes,
        original_filename=file.name
    )
    
    if not stored_path:
        raise Exception(f"Storage upload failed for {file.name}")
    
    data = {
        "file_name": file.name,
        "file_path": extract_s3_key(stored_path) or stored_path,
        "file_size": file.size,
        "file_type": getattr(file, "content_type", None)
    }
    if extra_data:
        data.update(extra_data)
    
    instance = metadata_model.objects.create(**data)
    return instance
