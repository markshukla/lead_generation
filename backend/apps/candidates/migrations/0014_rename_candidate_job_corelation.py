# Rename model CandidateJobDescription -> CandidateJobCorelation and DB table
# candidate_job_description -> candidate_job_corelation.
#
# Database step is idempotent: skips ALTER ... RENAME if the old table is already gone
# (e.g. partial apply or manual rename). State is always updated via state_operations.

from django.db import migrations


def _table_exists(connection, table_name: str) -> bool:
    with connection.cursor() as cursor:
        if connection.vendor == "postgresql":
            cursor.execute(
                """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = current_schema()
                  AND table_name = %s
                """,
                [table_name],
            )
        elif connection.vendor == "sqlite":
            cursor.execute(
                "SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ? LIMIT 1",
                [table_name],
            )
        else:
            cursor.execute(
                """
                SELECT 1 FROM information_schema.tables
                WHERE table_name = %s
                """,
                [table_name],
            )
        return cursor.fetchone() is not None


def _execute_rename(connection, old: str, new: str) -> None:
    """Rename table old -> new (PostgreSQL / SQLite)."""
    if connection.vendor == "postgresql":
        sql = f'ALTER TABLE "{old}" RENAME TO "{new}"'
    elif connection.vendor == "sqlite":
        sql = f"ALTER TABLE {old} RENAME TO {new}"
    else:
        raise NotImplementedError(
            f"candidates.0014 table rename is not implemented for {connection.vendor!r}"
        )
    with connection.cursor() as cursor:
        cursor.execute(sql)


def rename_table_forwards(apps, schema_editor):
    conn = schema_editor.connection
    has_old = _table_exists(conn, "candidate_job_description")
    has_new = _table_exists(conn, "candidate_job_corelation")
    if has_old and not has_new:
        _execute_rename(conn, "candidate_job_description", "candidate_job_corelation")


def rename_table_backwards(apps, schema_editor):
    conn = schema_editor.connection
    has_old = _table_exists(conn, "candidate_job_description")
    has_new = _table_exists(conn, "candidate_job_corelation")
    if has_new and not has_old:
        _execute_rename(conn, "candidate_job_corelation", "candidate_job_description")


class Migration(migrations.Migration):

    dependencies = [
        ("candidates", "0013_candidatejobdescription_lead"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(rename_table_forwards, rename_table_backwards),
            ],
            state_operations=[
                migrations.RenameModel(
                    old_name="CandidateJobDescription",
                    new_name="CandidateJobCorelation",
                ),
                migrations.AlterModelTable(
                    name="CandidateJobCorelation",
                    table="candidate_job_corelation",
                ),
            ],
        ),
    ]
