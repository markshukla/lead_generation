"""
End-to-end checks for Candidate ↔ JobDescription linking, replacement semantics,
bulk-import attribution, and best-match list/count alignment.
"""

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from apps.candidates.choices import BulkImportState, CandidateJobLinkSource, CandidateJobStage, CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates.services import candidate_service
from apps.jobs.models.job_model import JobDescription
from apps.leads.models.lead_model import Lead


def _active_manual_import_links(candidate_id: int):
    return CandidateJobCorelation.objects.filter(
        candidate_id=candidate_id,
        source__in=(CandidateJobLinkSource.MANUAL, CandidateJobLinkSource.IMPORT),
        is_active=True,
    )


class CandidateJobLinkingTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="rec@example.com", password="x")
        self.other = User.objects.create_user(email="other@example.com", password="x")
        self.client.force_authenticate(self.user)

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Ali",
            last_name="Corp",
            email="ali.corp@test.example",
            company_name="Acme",
        )
        self.lead_foreign = Lead.objects.create(
            owner=self.other,
            first_name="X",
            last_name="Y",
            email="yz.foreign@test.example",
            company_name="OtherCo",
        )
        self.job_a = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Rust Engineer",
            experience_min=None,
            experience_max=None,
        )
        self.job_b = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Go Engineer",
            experience_min=None,
            experience_max=None,
        )
        self.job_foreign = JobDescription.objects.create(
            lead=self.lead_foreign,
            industry_designation="Secret Role",
            experience_min=None,
            experience_max=None,
        )

    def test_create_candidate_with_job_creates_single_active_row(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Ada",
                "primary_email": "ada@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]

        qs = CandidateJobCorelation.objects.filter(
            candidate_id=cid,
            job_description_id=self.job_a.pk,
            is_active=True,
        )
        self.assertEqual(qs.count(), 1)

        # Second applicant can reuse the same job posting.
        r2 = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Bob",
                "primary_email": "bob@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED, r2.data)

    def test_re_save_same_job_no_duplicate_active_rows(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Eve",
                "primary_email": "eve@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {
                "full_name": "Eve Updated",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK, r2.data)
        rows = CandidateJobCorelation.objects.filter(
            candidate_id=cid,
            job_description_id=self.job_a.pk,
            is_active=True,
        )
        self.assertEqual(rows.count(), 1)

    def test_switch_manual_job_soft_deletes_previous_recruiter_link(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Ian",
                "primary_email": "ian@example.com",
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {
                "job_description_id": self.job_b.pk,
            },
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK, r2.data)

        self.assertFalse(
            CandidateJobCorelation.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_a.pk,
                is_active=True,
            ).exists()
        )
        self.assertTrue(
            CandidateJobCorelation.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_b.pk,
                is_active=True,
            ).exists()
        )
        self.assertEqual(_active_manual_import_links(cid).count(), 1)

    def test_foreign_job_blocked_by_serializer_and_service(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "No",
                "primary_email": "no@example.com",
                "job_description_id": self.job_foreign.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, r.data)

        cand = Candidate.objects.create(user=self.user, full_name="Solo", primary_email="solo@example.com")
        linked = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=cand,
            job_description_id=self.job_foreign.pk,
            company_id=None,
        )
        self.assertIsNone(linked)

    def test_bulk_draft_sets_import_source(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Bulkie",
                "primary_email": "bulkie@example.com",
                "bulk_import_state": BulkImportState.DRAFT,
                "job_description_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]
        row = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertEqual(row.source, CandidateJobLinkSource.IMPORT)

    def test_best_match_counts_matches_list_when_only_linked_no_rules(self):
        """Job titles may be absent so rule params empty; counts still mirror list."""
        job_empty = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="",
            client_job_designation="",
            experience_min=None,
            experience_max=None,
        )

        rr = self.client.post(
            "/candidates/candidates/",
            {"full_name": "Link-only", "primary_email": "linkonly@example.com", "job_description_id": job_empty.pk},
            format="json",
        )
        self.assertEqual(rr.status_code, status.HTTP_201_CREATED, rr.data)

        gl = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(job_empty.pk)},
            format="json",
        )
        self.assertEqual(gl.status_code, status.HTTP_200_OK, gl.data)
        envelope = gl.data["data"]
        list_count = envelope.get("count", len(envelope.get("results", [])))

        gc = self.client.post("/jobs/job-descriptions/best-match-counts/", {"job_ids": [job_empty.pk]}, format="json")
        self.assertEqual(gc.status_code, status.HTTP_200_OK, gc.data)
        n = gc.data["data"]["counts"][str(job_empty.pk)]
        self.assertEqual(n, list_count)

    def test_automated_link_preserved_when_recruiter_picks_manual_job(self):
        cand = Candidate.objects.create(user=self.user, full_name="Mix", primary_email="mix@example.com")
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.BEST_MATCH,
        )
        rx = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=cand,
            job_description_id=self.job_b.pk,
            link_source=CandidateJobLinkSource.MANUAL,
        )
        self.assertIsNotNone(rx)

        automated = CandidateJobCorelation.objects.filter(
            candidate=cand,
            job_description=self.job_a,
            source=CandidateJobLinkSource.BEST_MATCH,
            is_active=True,
        )
        self.assertTrue(automated.exists())


class RemoveFromShortlistApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="shortlist-remove@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Short",
            last_name="List",
            email="shortlist@example.com",
            company_name="Shortlist Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Data Engineer",
            experience_min=2,
            experience_max=8,
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Pool Candidate",
            primary_email="pool@example.com",
            status=CandidateStatus.SHORTLISTED,
            years_of_experience=4,
            industry_designation="Data Engineer",
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )

    def test_remove_from_shortlist_excludes_candidate_from_best_match_list(self):
        before = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk)},
            format="json",
        )
        self.assertEqual(before.status_code, status.HTTP_200_OK)
        self.assertEqual(before.data["data"]["count"], 1)

        response = self.client.post(
            f"/jobs/job-descriptions/{self.job.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["data"]["removed_from_shortlist"])
        self.assertEqual(response.data["data"]["candidate_status"], CandidateStatus.SUBMITTED)

        after = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk)},
            format="json",
        )
        self.assertEqual(after.status_code, status.HTTP_200_OK)
        self.assertEqual(after.data["data"]["count"], 0)

        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.SUBMITTED)
        self.assertTrue(self.candidate.is_active)
        link = CandidateJobCorelation.objects.get(
            candidate=self.candidate,
            job_description=self.job,
            is_active=True,
        )
        self.assertEqual(link.stage, CandidateJobStage.WITHDRAWN)

    def test_remove_rejects_inaccessible_candidate(self):
        other = get_user_model().objects.create_user(email="other-shortlist@example.com", password="x")
        hidden = Candidate.objects.create(user=other, full_name="Hidden", primary_email="hidden@example.com")

        response = self.client.post(
            f"/jobs/job-descriptions/{self.job.pk}/remove-from-shortlist/",
            {"candidate_id": hidden.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_remove_does_not_delete_candidate_or_notes(self):
        from apps.notes.models import Note

        Note.objects.create(user=self.user, candidate=self.candidate, note="Keep this note")
        response = self.client.post(
            f"/jobs/job-descriptions/{self.job.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(Candidate.objects.filter(pk=self.candidate.pk, is_active=True).exists())
        self.assertTrue(Note.objects.filter(candidate=self.candidate).exists())


class ShortlistRestoreApiTests(APITestCase):
    """Restore path: remove from shortlist → re-shortlist via status, QnA, or job link."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="restore@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Restore",
            last_name="Co",
            email="restore@example.com",
            company_name="Restore Co",
        )
        self.job_a = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Backend Engineer",
            experience_min=2,
            experience_max=10,
        )
        self.job_b = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Platform Engineer",
            experience_min=2,
            experience_max=10,
        )
        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Cycle Candidate",
            primary_email="cycle@example.com",
            status=CandidateStatus.SHORTLISTED,
            years_of_experience=5,
            industry_designation="Backend Engineer",
        )
        self.link_a = CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )

    def _remove(self, job):
        return self.client.post(
            f"/jobs/job-descriptions/{job.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )

    def _restore_via_status(self, job):
        return self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"status": CandidateStatus.SHORTLISTED, "shortlist_job_id": job.pk},
            format="json",
        )

    def _best_match_count(self, job):
        response = self.client.post(
            "/jobs/job-descriptions/best-match-counts/",
            {"job_ids": [job.pk]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return response.data["data"]["counts"][str(job.pk)]

    def _best_match_list_ids(self, job):
        response = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(job.pk)},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return {row["id"] for row in response.data["data"]["results"]}

    def test_shortlist_remove_shortlist_cycle(self):
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))
        self.assertEqual(self._remove(self.job_a).status_code, status.HTTP_200_OK)
        self.assertNotIn(self.candidate.pk, self._best_match_list_ids(self.job_a))

        restore = self._restore_via_status(self.job_a)
        self.assertEqual(restore.status_code, status.HTTP_200_OK, restore.data)
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))

        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.SHORTLISTED)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.SHORTLISTED)

    def test_triple_shortlist_remove_cycle(self):
        for _ in range(3):
            self.assertEqual(self._remove(self.job_a).status_code, status.HTTP_200_OK)
            self.assertNotIn(self.candidate.pk, self._best_match_list_ids(self.job_a))
            self.assertEqual(self._restore_via_status(self.job_a).status_code, status.HTTP_200_OK)
            self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))

        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.SHORTLISTED)

    def test_restore_via_status_dropdown_clears_withdrawn(self):
        self._remove(self.job_a)
        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.WITHDRAWN)

        self.assertEqual(self._restore_via_status(self.job_a).status_code, status.HTTP_200_OK)
        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.SHORTLISTED)

    def test_restore_via_interview_qna_selected(self):
        from apps.interviews.models import InterviewQnA

        self._remove(self.job_a)
        qna = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job_a,
            lead=self.lead,
            interview_round="HR",
            interview_status="scheduled",
            candidate_answer=[{"question": "Fit?", "answer": "Yes"}],
        )

        update = self.client.patch(
            f"/interviews/qna/{qna.pk}/",
            {"interview_status": "selected"},
            format="json",
        )
        self.assertEqual(update.status_code, status.HTTP_200_OK, update.data)
        self.assertEqual(update.data["data"]["candidate_status"], CandidateStatus.SHORTLISTED)

        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.SHORTLISTED)
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))

    def test_counts_refresh_after_restore(self):
        self.assertEqual(self._best_match_count(self.job_a), 1)
        self._remove(self.job_a)
        self.assertEqual(self._best_match_count(self.job_a), 0)
        self._restore_via_status(self.job_a)
        self.assertEqual(self._best_match_count(self.job_a), 1)

    def test_restore_via_job_link_clears_withdrawn(self):
        self._remove(self.job_a)
        linked = candidate_service.link_candidate_to_job_description(
            user=self.user,
            candidate=self.candidate,
            job_description_id=self.job_a.pk,
        )
        self.assertIsNotNone(linked)
        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.MATCHED)
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))

    def test_multi_job_remove_a_does_not_affect_b(self):
        link_b = CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_b,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_a))
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_b))

        self._remove(self.job_a)
        self.assertNotIn(self.candidate.pk, self._best_match_list_ids(self.job_a))
        self.assertIn(self.candidate.pk, self._best_match_list_ids(self.job_b))

        self.link_a.refresh_from_db()
        link_b.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.WITHDRAWN)
        self.assertEqual(link_b.stage, CandidateJobStage.SHORTLISTED)

    def test_remove_does_not_downgrade_global_status_when_shortlisted_elsewhere(self):
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_b,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )
        self._remove(self.job_a)
        self.candidate.refresh_from_db()
        self.assertEqual(self.candidate.status, CandidateStatus.SHORTLISTED)

    def test_notes_and_interviews_preserved_through_restore_cycle(self):
        from apps.interviews.models import InterviewQnA
        from apps.notes.models import Note

        note = Note.objects.create(user=self.user, candidate=self.candidate, note="Pipeline note")
        qna = InterviewQnA.objects.create(
            candidate=self.candidate,
            job=self.job_a,
            lead=self.lead,
            interview_round="L1",
            interview_status="completed",
            candidate_answer=[{"question": "Q1", "answer": "A1"}],
        )

        self._remove(self.job_a)
        self._restore_via_status(self.job_a)

        self.assertTrue(Note.objects.filter(pk=note.pk).exists())
        self.assertTrue(InterviewQnA.objects.filter(pk=qna.pk).exists())
        self.link_a.refresh_from_db()
        self.assertEqual(self.link_a.stage, CandidateJobStage.SHORTLISTED)

