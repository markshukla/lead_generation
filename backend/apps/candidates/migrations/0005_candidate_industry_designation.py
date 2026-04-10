from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0004_alter_candidate_created_at_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidate",
            name="industry_designation",
            field=models.CharField(
                blank=True,
                help_text="Standard / industry-facing title for this candidate (aligned with job industry designation).",
                max_length=100,
                null=True,
                verbose_name="Industry designation",
            ),
        ),
    ]
