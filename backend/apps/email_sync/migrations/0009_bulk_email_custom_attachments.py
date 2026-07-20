# Generated manually for bulk email custom attachments

import apps.email_sync.models.bulk_email_custom_attachment
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("email_sync", "0008_bulk_email_recipient_status_updated_idx"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="BulkEmailCustomAttachment",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "file",
                    models.FileField(upload_to=apps.email_sync.models.bulk_email_custom_attachment.bulk_email_custom_upload_path),
                ),
                ("original_filename", models.CharField(max_length=255)),
                ("content_type", models.CharField(blank=True, default="", max_length=128)),
                ("size_bytes", models.PositiveIntegerField(default=0)),
                (
                    "batch",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="custom_attachments",
                        to="email_sync.bulkemailbatch",
                    ),
                ),
                (
                    "uploaded_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="bulk_email_custom_attachments",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "bulk_email_custom_attachments",
            },
        ),
        migrations.AddIndex(
            model_name="bulkemailcustomattachment",
            index=models.Index(fields=["uploaded_by", "-created_at"], name="bulk_email_custom_uploader_idx"),
        ),
        migrations.AddIndex(
            model_name="bulkemailcustomattachment",
            index=models.Index(
                fields=["batch", "-created_at"],
                name="bulk_email_custom_batch_idx",
            ),
        ),
    ]
