from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0005_candidate_industry_designation"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidate",
            name="expected_joining",
            field=models.DateField(
                blank=True,
                help_text="Expected date the candidate can join the role.",
                null=True,
                verbose_name="Expected joining",
            ),
        ),
    ]
