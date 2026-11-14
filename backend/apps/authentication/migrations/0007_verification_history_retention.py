from django.db import migrations, models
from django.db.models import Q
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [
        ("authentication", "0006_add_query_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="emailphoneverification",
            name="consumed_at",
            field=models.DateTimeField(
                blank=True,
                help_text="When this verification record's temp token was consumed.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="emailphoneverification",
            name="created_at",
            field=models.DateTimeField(
                auto_now_add=True,
                default=django.utils.timezone.now,
                help_text="When this verification record was created.",
            ),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="emailphoneverification",
            name="invalidated_at",
            field=models.DateTimeField(
                blank=True,
                help_text="When this verification record was invalidated or superseded.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="emailphoneverification",
            name="invalidation_reason",
            field=models.CharField(
                blank=True,
                default="",
                help_text="Why this verification record was invalidated.",
                max_length=64,
            ),
        ),
        migrations.AddField(
            model_name="emailphoneverification",
            name="is_active",
            field=models.BooleanField(
                db_index=True,
                default=True,
                help_text="Whether this verification record is the current active one.",
            ),
        ),
        migrations.AddField(
            model_name="emailphoneverification",
            name="updated_at",
            field=models.DateTimeField(
                auto_now=True,
                default=django.utils.timezone.now,
                help_text="When this verification record was last updated.",
            ),
            preserve_default=False,
        ),
        migrations.AlterField(
            model_name="emailphoneverification",
            name="email",
            field=models.EmailField(
                blank=True,
                help_text="Email being verified.",
                max_length=254,
                null=True,
            ),
        ),
        migrations.AlterField(
            model_name="emailphoneverification",
            name="phone",
            field=models.CharField(
                blank=True,
                help_text="Phone number being verified.",
                max_length=20,
                null=True,
            ),
        ),
        migrations.AddConstraint(
            model_name="emailphoneverification",
            constraint=models.UniqueConstraint(
                condition=Q(email__isnull=False, is_active=True),
                fields=("email",),
                name="uniq_active_verification_email",
            ),
        ),
        migrations.AddConstraint(
            model_name="emailphoneverification",
            constraint=models.UniqueConstraint(
                condition=Q(phone__isnull=False, is_active=True),
                fields=("phone",),
                name="uniq_active_verification_phone",
            ),
        ),
    ]
