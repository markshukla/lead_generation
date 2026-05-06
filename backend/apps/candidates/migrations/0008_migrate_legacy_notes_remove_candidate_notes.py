"""
Copy legacy Candidate.notes into the notes table when a candidate has no Note rows,
then drop candidates.notes.

Candidates with non-empty notes but no owning user (user_id NULL) are skipped;
that text is only in the old column until manually handled.
"""

from django.db import migrations


def migrate_legacy_notes_to_note_table(apps, schema_editor):
    Candidate = apps.get_model("candidates", "Candidate")
    Note = apps.get_model("notes", "Note")

    for candidate in Candidate.objects.iterator():
        raw = getattr(candidate, "notes", None) or ""
        text = raw.strip()
        if not text:
            continue
        if Note.objects.filter(candidate_id=candidate.pk).exists():
            continue
        uid = getattr(candidate, "user_id", None)
        if not uid:
            continue
        Note.objects.create(
            user_id=uid,
            candidate_id=candidate.pk,
            lead_id=None,
            note=text,
        )


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0007_candidate_filter_indexes"),
        ("notes", "0003_backfill_candidate_notes_from_note_table"),
    ]

    operations = [
        migrations.RunPython(migrate_legacy_notes_to_note_table, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="candidate",
            name="notes",
        ),
    ]
