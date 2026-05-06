# Generated manually for best-match designation trigram (pg_trgm).

import django.contrib.postgres.indexes
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0009_add_bulk_import_state"),
    ]

    operations = [
        migrations.AddIndex(
            model_name="candidate",
            index=django.contrib.postgres.indexes.GinIndex(
                fields=["current_title"],
                name="candidate_cur_title_trgm",
                opclasses=["gin_trgm_ops"],
            ),
        ),
        migrations.AddIndex(
            model_name="candidate",
            index=django.contrib.postgres.indexes.GinIndex(
                fields=["industry_designation"],
                name="candidate_ind_desig_trgm",
                opclasses=["gin_trgm_ops"],
            ),
        ),
        migrations.AddIndex(
            model_name="candidate",
            index=django.contrib.postgres.indexes.GinIndex(
                fields=["designation_applied_for"],
                name="candidate_desig_appl_trgm",
                opclasses=["gin_trgm_ops"],
            ),
        ),
    ]
