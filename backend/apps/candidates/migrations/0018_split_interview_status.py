from django.db import migrations, models


CANDIDATE_STATUS_CHOICES = [
    ("new", "New"),
    ("contacted", "Contacted"),
    ("responded", "Responded"),
    ("screening", "Screening"),
    ("submitted", "Submitted to Client"),
    ("shortlisted", "Shortlisted"),
    ("coding_test", "Coding Test"),
    ("interview_l1", "Interview L1"),
    ("interview_l2", "Interview L2"),
    ("offer", "Offer"),
    ("hired", "Hired"),
    ("rejected", "Rejected"),
    ("archived", "Archived"),
]

JOB_STAGE_CHOICES = [
    ("matched", "Matched"),
    ("shortlisted", "Shortlisted"),
    ("interview_l1", "Interview L1"),
    ("interview_l2", "Interview L2"),
    ("offer", "Offer"),
    ("hired", "Hired"),
    ("rejected", "Rejected"),
    ("withdrawn", "Withdrawn"),
    ("on_hold", "On Hold"),
]


def migrate_interviewing_to_l1(apps, schema_editor):
    Candidate = apps.get_model("candidates", "Candidate")
    CandidateJobCorelation = apps.get_model("candidates", "CandidateJobCorelation")
    Candidate.objects.filter(status="interviewing").update(status="interview_l1")
    CandidateJobCorelation.objects.filter(stage="interviewing").update(stage="interview_l1")


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0017_add_coding_test_status"),
    ]

    operations = [
        migrations.RunPython(migrate_interviewing_to_l1, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="candidate",
            name="status",
            field=models.CharField(
                choices=CANDIDATE_STATUS_CHOICES,
                db_index=True,
                default="new",
                max_length=30,
            ),
        ),
        migrations.AlterField(
            model_name="candidatejobcorelation",
            name="stage",
            field=models.CharField(
                choices=JOB_STAGE_CHOICES,
                db_index=True,
                default="matched",
                help_text="Pipeline stage for this candidate on this job.",
                max_length=32,
            ),
        ),
    ]
