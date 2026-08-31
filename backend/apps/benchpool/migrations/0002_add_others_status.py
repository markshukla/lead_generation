from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("benchpool", "0001_initial"),
    ]

    operations = [
        migrations.AlterField(
            model_name="benchpoolcandidate",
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
                    ("archived", "Archived"),
                ],
                db_index=True,
                default="new",
                max_length=30,
            ),
        ),
    ]
