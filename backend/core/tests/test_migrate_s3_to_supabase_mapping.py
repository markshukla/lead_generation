"""Unit tests for S3→Supabase migration ownership mapping (no real S3/Supabase)."""

from django.test import SimpleTestCase

from core.management.commands.migrate_s3_to_supabase import (
    Command,
    MappingRecord,
    MigrationRow,
    S3Object,
)


class MigrateS3ToSupabaseMappingTests(SimpleTestCase):
    def setUp(self):
        from core.management.commands.migrate_s3_to_supabase import MigrationStats

        self.command = Command()
        self.command.stats = MigrationStats()
        self.command.prefix = ""

    def _build_rows(self, s3_objects, mapping_records):
        return self.command._build_migration_rows(s3_objects, mapping_records)

    def test_unmapped_s3_object(self):
        rows = self._build_rows(
            [S3Object(key="orphan/resume.pdf", listed_size=100)],
            [],
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].mapping_status, "unmapped")

    def test_ambiguous_single_s3_key_two_owners_skipped(self):
        record_a = MappingRecord(
            category="candidate_resume",
            owner_model="candidates.Candidate",
            owner_id="1",
            field_name="resume",
            source_key="resumes/shared.pdf",
            relative_key="resumes/shared.pdf",
            target_object_key="media/resumes/shared.pdf",
        )
        record_b = MappingRecord(
            category="candidate_resume",
            owner_model="candidates.Candidate",
            owner_id="2",
            field_name="resume",
            source_key="resumes/shared.pdf",
            relative_key="resumes/shared.pdf",
            target_object_key="media/resumes/shared.pdf",
        )
        rows = self._build_rows(
            [S3Object(key="resumes/shared.pdf", listed_size=100)],
            [record_a, record_b],
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].mapping_status, "ambiguous")
        self.assertIsNone(rows[0].owner_id)
        self.assertEqual(self.command.stats.ambiguous, 1)
        self.assertEqual(self.command.stats.cross_mapped_resumes, 1)

    def test_candidate_a_and_b_distinct_mappings(self):
        record_a = MappingRecord(
            category="candidate_resume",
            owner_model="candidates.Candidate",
            owner_id="10",
            field_name="resume",
            source_key="resumes/alice.pdf",
            relative_key="resumes/alice.pdf",
            target_object_key="media/resumes/alice.pdf",
        )
        record_b = MappingRecord(
            category="candidate_resume",
            owner_model="candidates.Candidate",
            owner_id="20",
            field_name="resume",
            source_key="resumes/bob.pdf",
            relative_key="resumes/bob.pdf",
            target_object_key="media/resumes/bob.pdf",
        )
        rows = self._build_rows(
            [
                S3Object(key="resumes/alice.pdf", listed_size=100),
                S3Object(key="resumes/bob.pdf", listed_size=200),
            ],
            [record_a, record_b],
        )
        mapped = [r for r in rows if r.mapping_status == "mapped"]
        self.assertEqual(len(mapped), 2)
        owner_ids = {r.owner_id for r in mapped}
        self.assertEqual(owner_ids, {"10", "20"})
        keys = {r.source_key for r in mapped}
        self.assertEqual(keys, {"resumes/alice.pdf", "resumes/bob.pdf"})

    def test_shared_jd_path_ambiguous_for_two_jobs(self):
        jd_a = MappingRecord(
            category="job_jd",
            owner_model="jobs.JobDescription",
            owner_id="100",
            field_name="jd_description",
            source_key="jd_descriptions/pasted-job-description.txt",
            relative_key="jd_descriptions/pasted-job-description.txt",
            target_object_key="media/jd_descriptions/pasted-job-description.txt",
        )
        jd_b = MappingRecord(
            category="job_jd",
            owner_model="jobs.JobDescription",
            owner_id="200",
            field_name="jd_description",
            source_key="jd_descriptions/pasted-job-description.txt",
            relative_key="jd_descriptions/pasted-job-description.txt",
            target_object_key="media/jd_descriptions/pasted-job-description.txt",
        )
        rows = self._build_rows(
            [S3Object(key="jd_descriptions/pasted-job-description.txt", listed_size=50)],
            [jd_a, jd_b],
        )
        self.assertEqual(rows[0].mapping_status, "ambiguous")
        self.assertEqual(self.command.stats.cross_mapped_jds, 1)

    def test_deterministic_mapped_row_fields(self):
        record = MappingRecord(
            category="email_attachment",
            owner_model="email_sync.EmailLog",
            owner_id="5",
            field_name="attachments[abc]",
            source_key="attachments/2026/05/28/319feeb5_Manoj Burji – Qa.pdf",
            relative_key="attachments/2026/05/28/319feeb5_Manoj Burji – Qa.pdf",
            target_object_key="media/attachments/2026/05/28/319feeb5_Manoj Burji – Qa.pdf",
        )
        rows = self._build_rows(
            [S3Object(key=record.source_key, listed_size=1000)],
            [record],
        )
        row: MigrationRow = rows[0]
        self.assertEqual(row.mapping_status, "mapped")
        self.assertEqual(row.owner_id, "5")
        self.assertEqual(row.relative_key, record.relative_key)
        self.assertEqual(row.target_object_key, record.target_object_key)
