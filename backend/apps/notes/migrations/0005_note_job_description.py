# Generated manually for job-level notes support.

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0012_document_job_owner_backfill_policy"),
        ("notes", "0004_add_query_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="note",
            name="job_description",
            field=models.ForeignKey(
                blank=True,
                help_text="The job posting this note is attached to (if applicable).",
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="notes",
                to="jobs.jobdescription",
            ),
        ),
        migrations.RemoveConstraint(
            model_name="note",
            name="ck_notes_exactly_one_target",
        ),
        migrations.AddConstraint(
            model_name="note",
            constraint=models.CheckConstraint(
                check=models.Q(
                    models.Q(
                        ("candidate__isnull", True),
                        ("job_description__isnull", True),
                        ("lead__isnull", False),
                    ),
                    models.Q(
                        ("candidate__isnull", False),
                        ("job_description__isnull", True),
                        ("lead__isnull", True),
                    ),
                    models.Q(
                        ("candidate__isnull", True),
                        ("job_description__isnull", False),
                        ("lead__isnull", True),
                    ),
                    _connector="OR",
                ),
                name="ck_notes_exactly_one_target",
            ),
        ),
        migrations.AddIndex(
            model_name="note",
            index=models.Index(fields=["job_description", "-created_at"], name="note_job_created_idx"),
        ),
    ]
