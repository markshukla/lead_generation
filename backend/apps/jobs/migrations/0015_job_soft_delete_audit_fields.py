# Generated migration for soft-delete audit fields on JobDescription.

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0014_unique_jd_upload_path"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="jobdescription",
            name="deleted_at",
            field=models.DateTimeField(
                blank=True,
                help_text="When this job was soft-deleted (used for retention purge).",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="jobdescription",
            name="deleted_by",
            field=models.ForeignKey(
                blank=True,
                help_text="User who soft-deleted this job.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="deleted_jobs",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name="jobdescription",
            index=models.Index(fields=["is_active", "deleted_at"], name="job_active_deleted_idx"),
        ),
    ]
