# One-time: mirror existing Note rows into Candidate.notes (same rules as note_service).

from django.db import migrations


def backfill_candidate_notes(apps, schema_editor):
    Note = apps.get_model("notes", "Note")
    Candidate = apps.get_model("candidates", "Candidate")
    candidate_ids = (
        Note.objects.exclude(candidate_id__isnull=True)
        .values_list("candidate_id", flat=True)
        .distinct()
    )
    for cid in candidate_ids:
        texts = list(
            Note.objects.filter(candidate_id=cid)
            .order_by("-created_at")
            .values_list("note", flat=True)
        )
        aggregated = "\n\n".join((t or "").strip() for t in texts if (t or "").strip())
        Candidate.objects.filter(pk=cid).update(notes=aggregated)


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0007_candidate_filter_indexes"),
        ("notes", "0002_alter_note_candidate_alter_note_created_at_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_candidate_notes, migrations.RunPython.noop),
    ]
