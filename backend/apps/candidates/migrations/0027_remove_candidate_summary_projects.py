from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0026_candidate_summary_projects"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="candidate",
            name="summary_projects",
        ),
    ]
