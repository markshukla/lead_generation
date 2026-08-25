# Replace legacy master location tables with the current Location schema.

import django.contrib.postgres.fields
import django.contrib.postgres.indexes
from django.db import migrations, models


def remove_ghost_migration(apps, schema_editor):
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "DELETE FROM django_migrations WHERE app = %s AND name = %s",
            ["master", "0003_location_models"],
        )


class Migration(migrations.Migration):

    dependencies = [
        ("master", "0003_location"),
    ]

    operations = [
        migrations.RunPython(remove_ghost_migration, migrations.RunPython.noop),
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(
                    sql="""
                    DROP TABLE IF EXISTS master_location_aliases CASCADE;
                    DROP TABLE IF EXISTS master_locations CASCADE;
                    """,
                    reverse_sql=migrations.RunSQL.noop,
                ),
                migrations.CreateModel(
                    name="Location",
                    fields=[
                        (
                            "id",
                            models.BigAutoField(
                                auto_created=True,
                                primary_key=True,
                                serialize=False,
                                verbose_name="ID",
                            ),
                        ),
                        ("created_at", models.DateTimeField(auto_now_add=True)),
                        ("updated_at", models.DateTimeField(auto_now=True)),
                        (
                            "city",
                            models.CharField(
                                help_text="Primary city name.",
                                max_length=100,
                            ),
                        ),
                        (
                            "state",
                            models.CharField(
                                help_text="State or union territory.",
                                max_length=100,
                            ),
                        ),
                        (
                            "display_label",
                            models.CharField(
                                help_text="Canonical label stored on candidates/jobs, e.g. Bengaluru, Karnataka.",
                                max_length=200,
                                unique=True,
                            ),
                        ),
                        (
                            "tier",
                            models.PositiveSmallIntegerField(
                                default=2,
                                help_text="1 = metro, 2 = tier-2, 3 = tier-3 (search ranking tiebreaker).",
                            ),
                        ),
                        (
                            "aliases",
                            django.contrib.postgres.fields.ArrayField(
                                base_field=models.CharField(max_length=100),
                                blank=True,
                                default=list,
                                help_text='Alternate names, e.g. ["Bangalore", "BLR"].',
                                size=None,
                            ),
                        ),
                        ("is_active", models.BooleanField(default=True)),
                    ],
                    options={
                        "db_table": "master_locations",
                        "ordering": ["tier", "display_label"],
                        "indexes": [
                            django.contrib.postgres.indexes.GinIndex(
                                fields=["aliases"],
                                name="master_loc_aliases_gin",
                            )
                        ],
                    },
                ),
            ],
            state_operations=[],
        ),
    ]
