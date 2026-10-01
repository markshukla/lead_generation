from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0027_remove_candidate_summary_projects"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidate",
            name="resume_ai_recovery_text",
            field=models.TextField(
                blank=True,
                null=True,
                help_text=(
                    "AI-derived structured recovery when document extraction failed or was "
                    "unusable. Not original resume document text."
                ),
            ),
        ),
        migrations.AlterField(
            model_name="candidate",
            name="resume_raw_text",
            field=models.TextField(
                blank=True,
                null=True,
                help_text="Plain text extracted deterministically from the uploaded resume document.",
            ),
        ),
    ]
