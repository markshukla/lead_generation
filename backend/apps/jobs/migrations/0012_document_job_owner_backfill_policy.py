"""
Document that 0011_backfill_job_owner must not be repeated.

That migration copied Lead.owner into Job.owner for legacy NULL rows. Lead Owner and
Job Owner are distinct business roles; automatic cross-assignment is incorrect.

Historical rows already touched by 0011 should be reviewed manually in each environment.
New jobs require an explicit owner_id from the API (see JobDescriptionCreateUpdateSerializer).
"""

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0011_backfill_job_owner"),
    ]

    operations = []
