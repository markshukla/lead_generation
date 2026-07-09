from django.db import migrations, models

import apps.jobs.models.job_model


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0013_jobdescription_job_refer_links"),
    ]

    operations = [
        migrations.AlterField(
            model_name="jobdescription",
            name="jd_description",
            field=models.FileField(
                blank=True,
                help_text="Original Job Description file upload.",
                null=True,
                upload_to=apps.jobs.models.job_model.job_jd_upload_path,
            ),
        ),
    ]
