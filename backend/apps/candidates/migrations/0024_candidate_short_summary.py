# Generated manually for candidate short summary (Phase 1).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0023_add_others_status"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidate",
            name="short_summary",
            field=models.TextField(
                blank=True,
                help_text="Report-friendly 1–2 line candidate overview (generated from profile + resume).",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="candidate",
            name="short_summary_generated_at",
            field=models.DateTimeField(
                blank=True,
                help_text="When short_summary was last generated.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="candidate",
            name="short_summary_source",
            field=models.CharField(
                blank=True,
                choices=[("rules", "Rules"), ("ai", "AI")],
                help_text="How short_summary was produced (rules or AI).",
                max_length=16,
                null=True,
            ),
        ),
    ]
