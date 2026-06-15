# Generated manually for Phase 1 job archive fields.

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("jobs", "0008_add_query_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="jobdescription",
            name="is_archived",
            field=models.BooleanField(
                db_index=True,
                default=False,
                help_text="Hidden from default job lists; does not delete related pipeline data.",
            ),
        ),
        migrations.AddField(
            model_name="jobdescription",
            name="archived_at",
            field=models.DateTimeField(
                blank=True,
                help_text="When this job was archived.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="jobdescription",
            name="archived_by",
            field=models.ForeignKey(
                blank=True,
                help_text="User who archived this job.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="archived_jobs",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name="jobdescription",
            index=models.Index(fields=["is_archived", "-created_at"], name="job_archived_created_idx"),
        ),
        migrations.AddIndex(
            model_name="jobdescription",
            index=models.Index(fields=["lead", "is_archived"], name="job_lead_archived_idx"),
        ),
    ]
