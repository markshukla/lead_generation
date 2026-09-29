from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0024_candidate_short_summary"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="candidate",
            name="short_summary_generated_at",
        ),
        migrations.RemoveField(
            model_name="candidate",
            name="short_summary_source",
        ),
    ]
