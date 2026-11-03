# Activity timestamp for recruitment sorting (standalone on lead-based schema).

from django.db import migrations, models
from django.db.models import Max
from django.utils import timezone


def backfill_last_activity_at(apps, schema_editor):
    JobDescription = apps.get_model("jobs", "JobDescription")
    CandidateJobCorelation = apps.get_model("candidates", "CandidateJobCorelation")

    link_activity = {
        row["job_description_id"]: row["m"]
        for row in CandidateJobCorelation.objects.filter(is_active=True)
        .values("job_description_id")
        .annotate(m=Max("updated_at"))
    }
    for job in JobDescription.objects.all().iterator(chunk_size=500):
        link_ts = link_activity.get(job.pk)
        ts = link_ts or job.updated_at or job.created_at or timezone.now()
        JobDescription.objects.filter(pk=job.pk).update(last_activity_at=ts)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0017_jobdescription_workspace_notes"),
        ("candidates", "0028_candidate_resume_ai_recovery_text"),
    ]

    operations = [
        migrations.AddField(
            model_name="jobdescription",
            name="last_activity_at",
            field=models.DateTimeField(
                db_index=True,
                default=timezone.now,
                help_text="Last meaningful job or job-scoped recruitment activity (sorting).",
            ),
        ),
        migrations.RunPython(backfill_last_activity_at, noop_reverse),
    ]
