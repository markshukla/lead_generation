# Candidate email threading — candidate FK + mailbox on EmailLog

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0014_rename_candidate_job_corelation"),
        ("email_sync", "0002_emailsyncstate"),
    ]

    operations = [
        migrations.AddField(
            model_name="emaillog",
            name="mailbox",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                help_text="Source mailbox UPN (OUTLOOK_MAILBOX today; multi-mailbox later).",
                max_length=255,
            ),
        ),
        migrations.AddField(
            model_name="emaillog",
            name="candidate",
            field=models.ForeignKey(
                blank=True,
                help_text="Matched candidate from participant emails at sync time.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="email_logs",
                to="candidates.candidate",
            ),
        ),
        migrations.AddIndex(
            model_name="emaillog",
            index=models.Index(fields=["candidate", "-sent_at"], name="email_logs_candidate_sent_idx"),
        ),
        migrations.AddIndex(
            model_name="emaillog",
            index=models.Index(fields=["mailbox", "sent_at"], name="email_logs_mailbox_sent_idx"),
        ),
    ]
