from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0025_remove_candidate_short_summary_metadata"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidate",
            name="summary_projects",
            field=models.TextField(
                blank=True,
                help_text="Notable project(s) from resume for shortlist reports (generated with short_summary).",
                max_length=500,
                null=True,
            ),
        ),
    ]
