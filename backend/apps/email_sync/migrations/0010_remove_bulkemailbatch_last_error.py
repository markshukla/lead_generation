from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("email_sync", "0009_bulk_email_custom_attachments"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="bulkemailbatch",
            name="last_error",
        ),
    ]
