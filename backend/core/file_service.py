from django.db import transaction
from core.s3_helper import upload_attachment_to_s3
import os

@transaction.atomic
def attachments_append(file, metadata_model, folder_prefix="attachments", extra_data=None):
    """
    Generic function to upload file to S3 using s3_helper and save metadata to DB.
    
    Args:
        file: InMemoryUploadedFile / File object
        metadata_model: Django model to save metadata
        folder_prefix: str, base folder in S3
        extra_data: dict, extra fields to save in DB
    
    Returns:
        instance of metadata_model
    """
   
    file_bytes = file.read()
    
    s3_url = upload_attachment_to_s3(
        file_bytes=file_bytes,
        original_filename=file.name
    )
    
    if not s3_url:
        raise Exception(f"S3 upload failed for {file.name}")
    
    data = {
        "file_name": file.name,
        "file_path": s3_url,
        "file_size": file.size,
        "file_type": getattr(file, "content_type", None)
    }
    if extra_data:
        data.update(extra_data)
    
    instance = metadata_model.objects.create(**data)
    return instance
