from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0020_remove_candidate_ats_profile"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="candidatejobcorelation",
            name="candidate_coordinator",
            field=models.ForeignKey(
                blank=True,
                help_text="Internal recruiter coordinating this candidate on this job.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="coordinated_candidates",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name="candidatejobcorelation",
            index=models.Index(
                fields=["candidate_coordinator", "job_description"],
                name="cjd_coord_job_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="candidatejobcorelation",
            index=models.Index(
                fields=["candidate_coordinator", "stage"],
                name="cjd_coord_stage_idx",
            ),
        ),
    ]
