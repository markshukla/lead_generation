import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("jobs", "0009_job_archive_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="jobdescription",
            name="owner",
            field=models.ForeignKey(
                blank=True,
                help_text="Internal recruiter responsible for managing this job.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="owned_jobs",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name="jobdescription",
            index=models.Index(fields=["owner", "-created_at"], name="job_owner_created_idx"),
        ),
    ]
