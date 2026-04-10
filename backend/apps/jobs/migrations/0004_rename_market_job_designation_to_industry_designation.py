from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0003_add_job_status"),
    ]

    operations = [
        migrations.RenameField(
            model_name="jobdescription",
            old_name="market_job_designation",
            new_name="industry_designation",
        ),
    ]
