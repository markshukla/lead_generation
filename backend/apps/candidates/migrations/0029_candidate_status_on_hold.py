from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0028_candidate_resume_ai_recovery_text"),
    ]

    operations = [
        migrations.AlterField(
            model_name="candidate",
            name="status",
            field=models.CharField(
                choices=[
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
                    ("others", "Others"),
                    ("on_hold", "On Hold"),
                    ("archived", "Archived"),
                ],
                db_index=True,
                default="new",
                max_length=30,
            ),
        ),
    ]
