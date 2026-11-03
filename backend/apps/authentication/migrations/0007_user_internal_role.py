import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("authentication", "0006_add_query_indexes"),
        ("companies", "0003_add_query_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="internal_role",
            field=models.ForeignKey(
                blank=True,
                help_text=(
                    "Phase 1 internal RBAC role (system template: Admin, Recruiter, or BDM). "
                    "Authoritative for API permissions when set."
                ),
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="internal_users",
                to="companies.role",
            ),
        ),
    ]
