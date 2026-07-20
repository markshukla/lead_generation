from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("email_sync", "0010_remove_bulkemailbatch_last_error"),
    ]

    operations = [
        migrations.AddField(
            model_name="bulkemailbatch",
            name="bcc_addresses",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="bulkemailbatch",
            name="cc_addresses",
            field=models.JSONField(blank=True, default=list),
        ),
    ]
