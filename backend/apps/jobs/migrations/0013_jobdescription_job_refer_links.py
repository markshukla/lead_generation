from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0012_document_job_owner_backfill_policy"),
    ]

    operations = [
        migrations.AddField(
            model_name="jobdescription",
            name="job_refer_links",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="External URLs for this job posting (LinkedIn, company careers page, etc.).",
            ),
        ),
    ]
