from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0016_phone_number_field"),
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
                    ("interviewing", "Interviewing"),
                    ("offer", "Offer"),
                    ("hired", "Hired"),
                    ("rejected", "Rejected"),
                    ("archived", "Archived"),
                ],
                db_index=True,
                default="new",
                max_length=30,
            ),
        ),
    ]
