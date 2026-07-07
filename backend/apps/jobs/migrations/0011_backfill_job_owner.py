from django.db import migrations


def backfill_job_owner_from_lead(apps, schema_editor):
    JobDescription = apps.get_model("jobs", "JobDescription")
    Lead = apps.get_model("leads", "Lead")

    lead_owner_by_id = dict(
        Lead.objects.exclude(owner_id__isnull=True).values_list("id", "owner_id")
    )
    for job in JobDescription.objects.filter(owner__isnull=True).only("id", "lead_id"):
        owner_id = lead_owner_by_id.get(job.lead_id)
        if owner_id:
            JobDescription.objects.filter(pk=job.pk).update(owner_id=owner_id)


class Migration(migrations.Migration):

    dependencies = [
        ("jobs", "0010_job_owner"),
        ("leads", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(backfill_job_owner_from_lead, migrations.RunPython.noop),
    ]
