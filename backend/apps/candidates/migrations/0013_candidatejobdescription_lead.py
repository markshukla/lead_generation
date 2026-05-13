# Generated manually: add denormalized lead FK + backfill from job_descriptions.lead_id

import django.db.models.deletion
from django.db import migrations, models


def backfill_candidate_job_lead_id(apps, schema_editor):
    CandidateJobDescription = apps.get_model("candidates", "CandidateJobDescription")
    JobDescription = apps.get_model("jobs", "JobDescription")
    job_to_lead = dict(JobDescription.objects.values_list("id", "lead_id"))
    batch = []
    batch_size = 500
    for row in CandidateJobDescription.objects.filter(lead_id__isnull=True).iterator(chunk_size=batch_size):
        lid = job_to_lead.get(row.job_description_id)
        if lid is None:
            continue
        row.lead_id = lid
        batch.append(row)
        if len(batch) >= batch_size:
            CandidateJobDescription.objects.bulk_update(batch, ["lead_id"], batch_size=batch_size)
            batch.clear()
    if batch:
        CandidateJobDescription.objects.bulk_update(batch, ["lead_id"], batch_size=batch_size)

    if CandidateJobDescription.objects.filter(lead_id__isnull=True).exists():
        raise RuntimeError(
            "candidate_job_description rows remain without lead_id "
            "(orphan job_description_id?). Fix data before applying this migration."
        )


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0012_remove_candidate_job_description_matched_at"),
        ("jobs", "0005_alter_jobdescription_industry_designation"),
        ("leads", "0007_alter_lead_company_domain"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidatejobdescription",
            name="lead",
            field=models.ForeignKey(
                blank=True,
                help_text="Denormalized client (lead); must match job_description.lead.",
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="candidate_job_links",
                to="leads.lead",
            ),
        ),
        migrations.RunPython(backfill_candidate_job_lead_id, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="candidatejobdescription",
            name="lead",
            field=models.ForeignKey(
                help_text="Denormalized client (lead); must match job_description.lead.",
                on_delete=django.db.models.deletion.CASCADE,
                related_name="candidate_job_links",
                to="leads.lead",
            ),
        ),
    ]
