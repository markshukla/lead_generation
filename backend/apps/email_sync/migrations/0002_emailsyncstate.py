# Generated for Phase 1 Outlook delta sync

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("email_sync", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="EmailSyncState",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "provider",
                    models.CharField(
                        choices=[
                            ("generic", "Generic / Default"),
                            ("gmail", "Google Workspace / Gmail"),
                            ("outlook", "Microsoft Outlook"),
                        ],
                        db_index=True,
                        default="outlook",
                        max_length=50,
                    ),
                ),
                ("mailbox", models.CharField(db_index=True, help_text="Shared mailbox UPN or object ID.", max_length=255)),
                ("folder", models.CharField(db_index=True, help_text="Mail folder, e.g. Inbox or SentItems.", max_length=100)),
                ("delta_link", models.TextField(blank=True, null=True)),
                ("next_link", models.TextField(blank=True, null=True)),
                ("last_synced_at", models.DateTimeField(blank=True, null=True)),
                ("last_message_received_at", models.DateTimeField(blank=True, null=True)),
                ("last_sync_status", models.CharField(blank=True, default="", max_length=32)),
                ("last_error", models.TextField(blank=True, null=True)),
                (
                    "user",
                    models.ForeignKey(
                        blank=True,
                        help_text="Recruiter who triggered sync; scopes state per user when set.",
                        null=True,
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="email_sync_states",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "email_sync_states",
            },
        ),
        migrations.AddIndex(
            model_name="emailsyncstate",
            index=models.Index(fields=["provider", "mailbox", "folder"], name="email_sync__provider_idx"),
        ),
        migrations.AddConstraint(
            model_name="emailsyncstate",
            constraint=models.UniqueConstraint(
                fields=("provider", "mailbox", "folder", "user"),
                name="uniq_email_sync_state_mailbox_folder_user",
            ),
        ),
    ]
