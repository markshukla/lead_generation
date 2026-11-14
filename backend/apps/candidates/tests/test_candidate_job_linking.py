"""
End-to-end checks for Candidate ↔ JobDescription linking, replacement semantics,
bulk-import attribution, and best-match list/count alignment.
"""

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.test import APIRequestFactory, APITestCase

from apps.candidates.choices import BulkImportState, CandidateJobLinkSource, CandidateJobStage, CandidateStatus
from apps.candidates.models import Candidate
from apps.candidates.models.candidate_job_corelation_model import CandidateJobCorelation
from apps.candidates import selectors as candidate_selectors
from apps.candidates.serializers import CandidateDetailSerializer
from apps.candidates.services import candidate_service
from apps.companies.choices import PermissionCodename
from apps.companies.models import Company, CompanyMember, Permission, Role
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

    def test_create_candidate_with_multiple_jobs_creates_all_links(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Multi",
                "primary_email": "multi@example.com",
                "job_description_ids": [self.job_a.pk, self.job_b.pk],
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]
        self.assertEqual(_active_manual_import_links(cid).count(), 2)
        linked_job_ids = set(
            _active_manual_import_links(cid).values_list("job_description_id", flat=True)
        )
        self.assertEqual(linked_job_ids, {self.job_a.pk, self.job_b.pk})

    def test_update_removes_one_link_keeps_other(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Partial",
                "primary_email": "partial@example.com",
                "job_description_ids": [self.job_a.pk, self.job_b.pk],
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"job_description_ids": [self.job_b.pk]},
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
        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(len(postings), 1)
        self.assertEqual(postings[0]["job_description_id"], self.job_b.pk)

    def test_update_syncs_recruiter_job_links(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Sync",
                "primary_email": "sync@example.com",
                "job_description_ids": [self.job_a.pk],
            },
            format="json",
        )
        cid = r.data["data"]["id"]

        r2 = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"job_description_ids": [self.job_b.pk]},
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

    def test_detail_includes_linked_job_postings(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Detail",
                "primary_email": "detail@example.com",
                "job_description_ids": [self.job_a.pk, self.job_b.pk],
            },
            format="json",
        )
        cid = r.data["data"]["id"]
        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        self.assertEqual(detail.status_code, status.HTTP_200_OK, detail.data)
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(len(postings), 2)
        ids = {p["job_description_id"] for p in postings}
        self.assertEqual(ids, {self.job_a.pk, self.job_b.pk})
        for posting in postings:
            self.assertTrue(posting["is_linkable"])
            self.assertFalse(posting["is_archived"])
            self.assertEqual(posting["status"], "open")

    def test_detail_serializer_uses_prefetched_job_links_without_extra_queries(self):
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Prefetch",
                "primary_email": "prefetch@example.com",
                "job_description_ids": [self.job_a.pk, self.job_b.pk],
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        cid = r.data["data"]["id"]

        candidate = candidate_selectors.get_candidate_detail_queryset(user=self.user).get(pk=cid)
        request = APIRequestFactory().get(f"/candidates/candidates/{cid}/")
        request.user = self.user

        with CaptureQueriesContext(connection) as ctx:
            payload = CandidateDetailSerializer(candidate, context={"request": request}).data

        self.assertEqual(len(ctx), 0, [query["sql"] for query in ctx.captured_queries])
        postings = payload.get("linked_job_postings") or []
        self.assertEqual(len(postings), 2)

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
        previous = CandidateJobCorelation.all_objects.get(
            candidate_id=cid,
            job_description_id=self.job_a.pk,
            source=CandidateJobLinkSource.MANUAL,
        )
        self.assertFalse(previous.is_active)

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


@override_settings(ENABLE_AUTO_SHORTLIST=False)
class AutoShortlistDisabledTests(APITestCase):
    """When ENABLE_AUTO_SHORTLIST=False, only explicit job links appear in Short Listed pools."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="auto-off@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Flag",
            last_name="Off",
            email="flag-off@example.com",
            company_name="Flag Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Python Developer",
            experience_min=3,
            experience_max=10,
        )
        self.rule_only = Candidate.objects.create(
            user=self.user,
            full_name="Rule Only",
            primary_email="rule-only@example.com",
            years_of_experience=5,
            industry_designation="Python Developer",
        )
        self.linked = Candidate.objects.create(
            user=self.user,
            full_name="Linked Manual",
            primary_email="linked-manual@example.com",
            years_of_experience=1,
            industry_designation="Unrelated Role",
        )
        CandidateJobCorelation.objects.create(
            candidate=self.linked,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )

    def _list_ids(self, job):
        r = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(job.pk)},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        results = r.data["data"].get("results", r.data["data"])
        return {row["id"] for row in results}

    def test_rule_only_candidate_excluded_when_flag_off(self):
        ids = self._list_ids(self.job)
        self.assertNotIn(self.rule_only.pk, ids)

    def test_manually_linked_candidate_included_when_flag_off(self):
        ids = self._list_ids(self.job)
        self.assertIn(self.linked.pk, ids)

    def test_counts_match_list_and_meta_empty_when_flag_off(self):
        gl = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk)},
            format="json",
        )
        self.assertEqual(gl.status_code, status.HTTP_200_OK, gl.data)
        envelope = gl.data["data"]
        list_count = envelope.get("count", len(envelope.get("results", [])))

        gc = self.client.post(
            "/jobs/job-descriptions/best-match-counts/",
            {"job_ids": [self.job.pk]},
            format="json",
        )
        self.assertEqual(gc.status_code, status.HTTP_200_OK, gc.data)
        n = gc.data["data"]["counts"][str(self.job.pk)]
        self.assertEqual(n, list_count)
        self.assertEqual(n, 1)
        self.assertEqual(gc.data["data"]["meta"][str(self.job.pk)]["applied"], [])

    def test_withdrawn_linked_candidate_excluded_when_flag_off(self):
        CandidateJobCorelation.objects.filter(
            candidate=self.linked,
            job_description=self.job,
        ).update(stage=CandidateJobStage.WITHDRAWN)

        ids = self._list_ids(self.job)
        self.assertNotIn(self.linked.pk, ids)


class RemoveFromShortlistApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="shortlist-remove@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.company = Company.objects.create(name="Shortlist Co", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        for code, name in (
            (PermissionCodename.CANDIDATE_READ, "View Candidates"),
            (PermissionCodename.JOB_READ, "View Jobs"),
            (PermissionCodename.JOB_UPDATE, "Update Jobs"),
        ):
            permission = Permission.objects.create(code=code, name=name)
            self.role.permissions.add(permission)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        self.client.credentials(HTTP_X_COMPANY_ID=str(self.company.pk))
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
        self.assertTrue(Candidate.objects.filter(pk=hidden.pk, is_active=True).exists())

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


class JobUpdatedAtShortlistActivityTests(APITestCase):
    """Shortlist mutations bump job_descriptions.updated_at for the affected job only."""

    def setUp(self):
        from datetime import timedelta

        from django.utils import timezone

        User = get_user_model()
        self.user = User.objects.create_user(email="job-touch@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.company = Company.objects.create(name="Touch Co", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", company=self.company, is_editable=False)
        for code, name in (
            (PermissionCodename.CANDIDATE_READ, "View Candidates"),
            (PermissionCodename.CANDIDATE_UPDATE, "Update Candidates"),
            (PermissionCodename.JOB_READ, "View Jobs"),
            (PermissionCodename.JOB_UPDATE, "Update Jobs"),
        ):
            permission = Permission.objects.create(code=code, name=name)
            self.role.permissions.add(permission)
        CompanyMember.objects.create(company=self.company, user=self.user, role=self.role, is_active=True)
        self.client.credentials(HTTP_X_COMPANY_ID=str(self.company.pk))

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Touch",
            last_name="Client",
            email="touch@example.com",
            company_name="Touch Co",
        )
        self.job_a = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Role A",
            experience_min=1,
            experience_max=5,
        )
        self.job_b = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Role B",
            experience_min=1,
            experience_max=5,
        )
        stale = timezone.now() - timedelta(days=30)
        JobDescription.objects.filter(pk__in=[self.job_a.pk, self.job_b.pk]).update(updated_at=stale)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        self.stale_updated_at = self.job_a.updated_at

        self.candidate = Candidate.objects.create(
            user=self.user,
            full_name="Dual Job Candidate",
            primary_email="dual@example.com",
            status=CandidateStatus.SHORTLISTED,
            years_of_experience=3,
            industry_designation="Role A",
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )
        CandidateJobCorelation.objects.create(
            candidate=self.candidate,
            job_description=self.job_b,
            lead=self.lead,
            stage=CandidateJobStage.SHORTLISTED,
            source=CandidateJobLinkSource.MANUAL,
        )

    def test_remove_from_shortlist_bumps_only_target_job(self):
        response = self.client.post(
            f"/jobs/job-descriptions/{self.job_a.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)
        self.assertEqual(self.job_b.updated_at, self.stale_updated_at)

    def test_restore_shortlist_via_status_bumps_target_job(self):
        self.client.post(
            f"/jobs/job-descriptions/{self.job_a.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {"status": CandidateStatus.SHORTLISTED, "shortlist_job_id": self.job_a.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)
        self.assertEqual(self.job_b.updated_at, self.stale_updated_at)

    def test_pipeline_job_id_patch_bumps_on_change_not_noop(self):
        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {
                "full_name": "Dual Job Candidate Updated",
                "pipeline_job_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)

        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        noop = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {
                "full_name": "Dual Job Candidate Updated",
                "pipeline_job_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(noop.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.assertEqual(self.job_a.updated_at, self.stale_updated_at)

    def test_reassign_coordinator_bumps_job(self):
        coordinator = get_user_model().objects.create_user(
            email="coord-touch@example.com",
            password="x",
            first_name="Coord",
            last_name="Touch",
        )
        CompanyMember.objects.create(company=self.company, user=coordinator, role=self.role, is_active=True)
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        response = self.client.post(
            f"/candidates/candidates/{self.candidate.pk}/reassign-coordinator/",
            {
                "job_description_id": self.job_a.pk,
                "candidate_coordinator_id": coordinator.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)

    def test_failed_remove_does_not_bump_job(self):
        other = get_user_model().objects.create_user(email="hidden-touch@example.com", password="x")
        hidden = Candidate.objects.create(user=other, full_name="Hidden", primary_email="hidden-touch@example.com")
        response = self.client.post(
            f"/jobs/job-descriptions/{self.job_a.pk}/remove-from-shortlist/",
            {"candidate_id": hidden.pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.job_a.refresh_from_db()
        self.assertEqual(self.job_a.updated_at, self.stale_updated_at)

    def test_status_change_with_pipeline_job_id_bumps_job(self):
        self.candidate.status = CandidateStatus.SUBMITTED
        self.candidate.save(update_fields=["status"])
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        response = self.client.patch(
            f"/candidates/candidates/{self.candidate.pk}/",
            {
                "status": CandidateStatus.INTERVIEW_L1,
                "pipeline_job_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)
        self.assertEqual(self.job_b.updated_at, self.stale_updated_at)

    def test_add_first_shortlist_link_bumps_job(self):
        lone = Candidate.objects.create(
            user=self.user,
            full_name="New Shortlist",
            primary_email="new-shortlist@example.com",
            status=CandidateStatus.NEW,
            years_of_experience=2,
            industry_designation="Role A",
        )
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        response = self.client.patch(
            f"/candidates/candidates/{lone.pk}/",
            {
                "status": CandidateStatus.SHORTLISTED,
                "shortlist_job_id": self.job_a.pk,
                "pipeline_job_id": self.job_a.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.assertGreater(self.job_a.updated_at, self.stale_updated_at)
        self.assertTrue(
            CandidateJobCorelation.objects.filter(
                candidate=lone,
                job_description=self.job_a,
                is_active=True,
            ).exists()
        )

    def test_sequential_job_updates_bump_independently(self):
        from datetime import timedelta

        from django.utils import timezone

        mid = timezone.now() - timedelta(days=10)
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        JobDescription.objects.filter(pk=self.job_b.pk).update(updated_at=mid)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()

        r1 = self.client.post(
            f"/jobs/job-descriptions/{self.job_a.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        ts_a_after_first = self.job_a.updated_at
        self.assertGreater(ts_a_after_first, self.stale_updated_at)

        r2 = self.client.post(
            f"/jobs/job-descriptions/{self.job_b.pk}/remove-from-shortlist/",
            {"candidate_id": self.candidate.pk},
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.job_b.refresh_from_db()
        self.assertEqual(self.job_a.updated_at, ts_a_after_first)
        self.assertGreater(self.job_b.updated_at, mid)

    def test_reassign_same_coordinator_does_not_bump_job(self):
        coordinator = get_user_model().objects.create_user(
            email="coord-same@example.com",
            password="x",
        )
        CompanyMember.objects.create(company=self.company, user=coordinator, role=self.role, is_active=True)
        link = CandidateJobCorelation.objects.get(candidate=self.candidate, job_description=self.job_a)
        link.candidate_coordinator = coordinator
        link.save(update_fields=["candidate_coordinator"])
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=self.stale_updated_at)
        self.job_a.refresh_from_db()

        response = self.client.post(
            f"/candidates/candidates/{self.candidate.pk}/reassign-coordinator/",
            {
                "job_description_id": self.job_a.pk,
                "candidate_coordinator_id": coordinator.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.job_a.refresh_from_db()
        self.assertEqual(self.job_a.updated_at, self.stale_updated_at)

    def test_jobs_list_api_orders_by_updated_at_when_requested(self):
        from datetime import timedelta

        from django.utils import timezone

        older = timezone.now() - timedelta(days=5)
        newer = timezone.now() - timedelta(hours=1)
        JobDescription.objects.filter(pk=self.job_a.pk).update(updated_at=older)
        JobDescription.objects.filter(pk=self.job_b.pk).update(updated_at=newer)

        response = self.client.get(
            "/jobs/job-descriptions/",
            {"ordering": "-updated_at", "page_size": 50},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in response.data["data"]["results"]]
        self.assertIn(self.job_a.pk, ids)
        self.assertIn(self.job_b.pk, ids)
        self.assertLess(ids.index(self.job_b.pk), ids.index(self.job_a.pk))


class CandidateCoordinatorTests(APITestCase):
    """Per-job candidate coordinator on candidate_job_corelation."""

    def setUp(self):
        from apps.companies.models import Company, CompanyMember, Role

        User = get_user_model()
        self.user = User.objects.create_user(
            email="coord-rec@example.com",
            password="x",
            first_name="Rec",
            last_name="Ruiter",
        )
        self.coordinator = User.objects.create_user(
            email="coord-member@example.com",
            password="x",
            first_name="Coord",
            last_name="One",
        )
        self.foreign_coordinator = User.objects.create_user(
            email="coord-foreign@example.com",
            password="x",
            first_name="Foreign",
            last_name="User",
        )
        self.client.force_authenticate(self.user)

        self.company = Company.objects.create(name="Coord Co", created_by=self.user)
        role = Role.objects.create(name="Recruiter", is_editable=False)
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=role,
            is_active=True,
        )
        CompanyMember.objects.create(
            company=self.company,
            user=self.coordinator,
            role=role,
            is_active=True,
        )

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Coord",
            last_name="Client",
            email="coord.client@example.com",
            company_name="Coord Co",
        )
        self.job_a = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Role A",
            experience_min=None,
            experience_max=None,
        )
        self.job_b = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Role B",
            experience_min=None,
            experience_max=None,
        )

    def test_create_with_structured_links_and_coordinator(self):
        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "With Coordinator",
                "primary_email": "with-coord@example.com",
                "candidate_job_links": [
                    {
                        "job_description_id": self.job_a.pk,
                        "candidate_coordinator_id": self.coordinator.pk,
                    }
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        cid = response.data["data"]["id"]
        link = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertEqual(link.candidate_coordinator_id, self.coordinator.pk)

    def test_update_coordinator_for_existing_link(self):
        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Update Coord",
                "primary_email": "update-coord@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        cid = create.data["data"]["id"]

        other = get_user_model().objects.create_user(
            email="coord-two@example.com",
            password="x",
            first_name="Coord",
            last_name="Two",
        )
        from apps.companies.models import CompanyMember, Role

        role = Role.objects.get(name="Recruiter")
        CompanyMember.objects.create(
            company=self.company,
            user=other,
            role=role,
            is_active=True,
        )

        patch = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": other.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK, patch.data)
        link = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertEqual(link.candidate_coordinator_id, other.pk)

    def test_two_jobs_two_different_coordinators(self):
        other = get_user_model().objects.create_user(
            email="coord-two@example.com",
            password="x",
        )
        from apps.companies.models import CompanyMember, Role

        role = Role.objects.get(name="Recruiter")
        CompanyMember.objects.create(
            company=self.company,
            user=other,
            role=role,
            is_active=True,
        )

        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Multi Coord",
                "primary_email": "multi-coord@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                    {"job_description_id": self.job_b.pk, "candidate_coordinator_id": other.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        cid = response.data["data"]["id"]
        link_a = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        link_b = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_b.pk)
        self.assertEqual(link_a.candidate_coordinator_id, self.coordinator.pk)
        self.assertEqual(link_b.candidate_coordinator_id, other.pk)

    def test_rejects_coordinator_from_another_company(self):
        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Bad Coord",
                "primary_email": "bad-coord@example.com",
                "candidate_job_links": [
                    {
                        "job_description_id": self.job_a.pk,
                        "candidate_coordinator_id": self.foreign_coordinator.pk,
                    }
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_detail_returns_candidate_coordinator(self):
        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Detail Coord",
                "primary_email": "detail-coord@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        cid = create.data["data"]["id"]
        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        self.assertEqual(detail.status_code, status.HTTP_200_OK, detail.data)
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(len(postings), 1)
        row = postings[0]
        self.assertEqual(row["candidate_coordinator_id"], self.coordinator.pk)
        self.assertEqual(row["candidate_coordinator"]["email"], self.coordinator.email)

    def test_best_match_list_returns_job_scoped_coordinator(self):
        cand = Candidate.objects.create(
            user=self.user,
            full_name="List Coord",
            primary_email="list-coord@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
            candidate_coordinator=self.coordinator,
        )

        response = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job_a.pk)},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        results = response.data["data"]["results"]
        row = next(item for item in results if item["id"] == cand.pk)
        self.assertEqual(row["candidate_coordinator"]["id"], self.coordinator.pk)
        self.assertEqual(row["candidate_coordinator"]["email"], self.coordinator.email)

    def test_legacy_job_description_ids_still_works(self):
        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Legacy Links",
                "primary_email": "legacy-links@example.com",
                "job_description_ids": [self.job_a.pk],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        cid = response.data["data"]["id"]
        link = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertIsNone(link.candidate_coordinator_id)

    def test_clear_coordinator_via_structured_payload(self):
        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Clear Coord",
                "primary_email": "clear-coord@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        cid = create.data["data"]["id"]
        patch = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"candidate_job_links": [{"job_description_id": self.job_a.pk, "candidate_coordinator_id": None}]},
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK, patch.data)
        link = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertIsNone(link.candidate_coordinator_id)
        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        posting = detail.data["data"]["linked_job_postings"][0]
        self.assertIsNone(posting["candidate_coordinator_id"])
        self.assertIsNone(posting["candidate_coordinator"])

    def test_reassign_coordinator_endpoint_updates_job_link(self):
        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Reassign Endpoint",
                "primary_email": "reassign-endpoint@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        cid = create.data["data"]["id"]

        other = get_user_model().objects.create_user(
            email="coord-reassign@example.com",
            password="x",
            first_name="Reassign",
            last_name="Target",
        )
        from apps.companies.models import CompanyMember, Role

        role = Role.objects.get(name="Recruiter")
        CompanyMember.objects.create(
            company=self.company,
            user=other,
            role=role,
            is_active=True,
        )

        response = self.client.post(
            f"/candidates/candidates/{cid}/reassign-coordinator/",
            {
                "job_description_id": self.job_a.pk,
                "candidate_coordinator_id": other.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        data = response.data["data"]
        self.assertEqual(data["candidate_coordinator_id"], other.pk)
        self.assertEqual(data["candidate_coordinator"]["email"], other.email)
        link = CandidateJobCorelation.objects.get(candidate_id=cid, job_description_id=self.job_a.pk)
        self.assertEqual(link.candidate_coordinator_id, other.pk)

    def test_reassign_coordinator_rejects_foreign_member(self):
        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Reassign Foreign",
                "primary_email": "reassign-foreign@example.com",
                "candidate_job_links": [
                    {"job_description_id": self.job_a.pk, "candidate_coordinator_id": self.coordinator.pk},
                ],
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        cid = create.data["data"]["id"]

        response = self.client.post(
            f"/candidates/candidates/{cid}/reassign-coordinator/",
            {
                "job_description_id": self.job_a.pk,
                "candidate_coordinator_id": self.foreign_coordinator.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_reassign_coordinator_returns_404_when_not_linked(self):
        from apps.candidates.models import Candidate

        cand = Candidate.objects.create(
            user=self.user,
            full_name="Unlinked",
            primary_email="unlinked-coord@example.com",
        )
        response = self.client.post(
            f"/candidates/candidates/{cand.pk}/reassign-coordinator/",
            {
                "job_description_id": self.job_a.pk,
                "candidate_coordinator_id": self.coordinator.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND, response.data)

    def test_csv_export_includes_coordinator_name(self):
        from apps.candidates.models import Candidate
        from apps.candidates.services.candidate_service import export_candidates_csv

        cand = Candidate.objects.create(
            user=self.user,
            full_name="CSV Coord",
            primary_email="csv-coord@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
            candidate_coordinator=self.coordinator,
        )
        response = export_candidates_csv(Candidate.objects.filter(pk=cand.pk))
        body = response.content.decode("utf-8")
        lines = body.strip().splitlines()
        self.assertIn("Candidate Coordinator", lines[0])
        self.assertIn("Coord One", lines[1])
        self.assertNotIn(f"User #{self.coordinator.pk}", body)

    def test_csv_export_multi_job_coordinators_semicolon_joined(self):
        import csv
        import io

        from apps.candidates.models import Candidate
        from apps.candidates.services.candidate_service import export_candidates_csv

        other = get_user_model().objects.create_user(
            email="csv-coord-b@example.com",
            password="x",
            first_name="Priya",
            last_name="Sharma",
        )
        from apps.companies.models import CompanyMember, Role

        role = Role.objects.get(name="Recruiter")
        CompanyMember.objects.create(company=self.company, user=other, role=role, is_active=True)

        cand = Candidate.objects.create(
            user=self.user,
            full_name="CSV Multi",
            primary_email="csv-multi@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
            candidate_coordinator=self.coordinator,
        )
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_b,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
            candidate_coordinator=other,
        )
        response = export_candidates_csv(Candidate.objects.filter(pk=cand.pk))
        rows = list(csv.reader(io.StringIO(response.content.decode("utf-8"))))
        self.assertEqual(len(rows[0]), 12)
        self.assertEqual(rows[0][-1], "Candidate Coordinator")
        self.assertIn("Coord One", rows[1][-1])
        self.assertIn("Priya Sharma", rows[1][-1])
        self.assertIn("; ", rows[1][-1])

    def test_csv_export_unassigned_when_no_coordinator(self):
        import csv
        import io

        from apps.candidates.models import Candidate
        from apps.candidates.services.candidate_service import export_candidates_csv

        cand = Candidate.objects.create(
            user=self.user,
            full_name="CSV Unassigned",
            primary_email="csv-unassigned@example.com",
        )
        CandidateJobCorelation.objects.create(
            candidate=cand,
            job_description=self.job_a,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        response = export_candidates_csv(Candidate.objects.filter(pk=cand.pk))
        rows = list(csv.reader(io.StringIO(response.content.decode("utf-8"))))
        self.assertEqual(rows[1][-1], "Unassigned")


class ArchivedClosedJobLinkLifecycleTests(APITestCase):
    """Archived/closed jobs remain as editable history; sync preserves unless removed."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="lifecycle@example.com", password="x")
        self.client.force_authenticate(self.user)

        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Life",
            last_name="Cycle",
            email="lifecycle.client@example.com",
            company_name="Lifecycle Co",
        )
        self.job_open = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Open Role",
            experience_min=None,
            experience_max=None,
        )
        self.job_active = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Active Role",
            experience_min=None,
            experience_max=None,
        )

    def _create_linked_candidate(self) -> int:
        r = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "History",
                "primary_email": "history@example.com",
                "job_description_ids": [self.job_open.pk],
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        return r.data["data"]["id"]

    def test_archived_job_after_linking_detail_flags_historical(self):
        cid = self._create_linked_candidate()
        archive = self.client.post(f"/jobs/job-descriptions/{self.job_open.pk}/archive/")
        self.assertEqual(archive.status_code, status.HTTP_200_OK, archive.data)

        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        self.assertEqual(detail.status_code, status.HTTP_200_OK, detail.data)
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(len(postings), 1)
        row = postings[0]
        self.assertEqual(row["job_description_id"], self.job_open.pk)
        self.assertTrue(row["is_archived"])
        self.assertFalse(row["is_linkable"])
        self.assertTrue(
            CandidateJobCorelation.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_open.pk,
                is_active=True,
            ).exists()
        )

    def test_closed_job_after_linking_detail_flags_historical(self):
        from core.enums import JobStatusChoice

        cid = self._create_linked_candidate()
        self.job_open.status = JobStatusChoice.CLOSED
        self.job_open.save(update_fields=["status", "updated_at"])

        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(len(postings), 1)
        row = postings[0]
        self.assertEqual(row["status"], JobStatusChoice.CLOSED)
        self.assertFalse(row["is_linkable"])
        self.assertFalse(row["is_archived"])

    def test_edit_without_touching_links_preserves_archived_link(self):
        cid = self._create_linked_candidate()
        self.client.post(f"/jobs/job-descriptions/{self.job_open.pk}/archive/")

        r = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"full_name": "History Updated"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertTrue(
            CandidateJobCorelation.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_open.pk,
                is_active=True,
            ).exists()
        )

    def test_edit_add_new_active_job_preserves_archived_historical(self):
        cid = self._create_linked_candidate()
        self.client.post(f"/jobs/job-descriptions/{self.job_open.pk}/archive/")

        r = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"job_description_ids": [self.job_open.pk, self.job_active.pk]},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        linked = set(
            _active_manual_import_links(cid).values_list("job_description_id", flat=True)
        )
        self.assertEqual(linked, {self.job_open.pk, self.job_active.pk})

        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        postings = detail.data["data"].get("linked_job_postings") or []
        by_id = {p["job_description_id"]: p for p in postings}
        self.assertFalse(by_id[self.job_open.pk]["is_linkable"])
        self.assertTrue(by_id[self.job_active.pk]["is_linkable"])

    def test_explicit_removal_of_archived_link(self):
        cid = self._create_linked_candidate()
        self.client.post(f"/jobs/job-descriptions/{self.job_open.pk}/archive/")

        r = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"job_description_ids": []},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertFalse(
            CandidateJobCorelation.objects.filter(
                candidate_id=cid,
                job_description_id=self.job_open.pk,
                is_active=True,
            ).exists()
        )

    def test_withdrawn_link_still_excluded_from_detail(self):
        cid = self._create_linked_candidate()
        link = CandidateJobCorelation.objects.get(
            candidate_id=cid,
            job_description_id=self.job_open.pk,
        )
        link.stage = CandidateJobStage.WITHDRAWN
        link.save(update_fields=["stage", "updated_at"])

        detail = self.client.get(f"/candidates/candidates/{cid}/", format="json")
        postings = detail.data["data"].get("linked_job_postings") or []
        self.assertEqual(postings, [])

    def test_sync_does_not_create_duplicate_links(self):
        cid = self._create_linked_candidate()
        r = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"job_description_ids": [self.job_open.pk, self.job_open.pk]},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual(_active_manual_import_links(cid).count(), 1)


@override_settings(ENABLE_AUTO_SHORTLIST=False)
class CandidateBestMatchOrderingTests(APITestCase):
    """Short Listed list accepts ordering on compensation, joining, notice, and location fields."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="sort@example.com", password="x")
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Sort",
            last_name="Co",
            email="sort-co@example.com",
            company_name="Sort Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            industry_designation="Data Engineer",
            experience_min=None,
            experience_max=None,
        )
        self.low_ctc = self._link_candidate(
            full_name="Low CTC",
            email="low@example.com",
            current_ctc=100_000,
            current_location="Bangalore",
            notice_period="30 Days",
        )
        self.high_ctc = self._link_candidate(
            full_name="High CTC",
            email="high@example.com",
            current_ctc=300_000,
            current_location="Mumbai",
            notice_period="Immediate",
        )

    def _link_candidate(self, *, full_name, email, current_ctc, current_location, notice_period):
        candidate = Candidate.objects.create(
            user=self.user,
            full_name=full_name,
            primary_email=email,
            current_ctc=current_ctc,
            current_location=current_location,
            notice_period=notice_period,
        )
        CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.job,
            lead=self.lead,
            stage=CandidateJobStage.MATCHED,
            source=CandidateJobLinkSource.MANUAL,
        )
        return candidate

    def _ordered_ids(self, ordering):
        r = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk), "ordering": ordering},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        results = r.data["data"].get("results", r.data["data"])
        return [row["id"] for row in results]

    def test_best_match_list_orders_by_current_ctc(self):
        self.assertEqual(
            self._ordered_ids("current_ctc"),
            [self.low_ctc.pk, self.high_ctc.pk],
        )
        self.assertEqual(
            self._ordered_ids("-current_ctc"),
            [self.high_ctc.pk, self.low_ctc.pk],
        )

    def test_best_match_list_orders_by_updated_at(self):
        Candidate.objects.filter(pk=self.low_ctc.pk).update(updated_at="2026-01-01T10:00:00Z")
        Candidate.objects.filter(pk=self.high_ctc.pk).update(updated_at="2026-06-01T10:00:00Z")
        self.assertEqual(
            self._ordered_ids("updated_at"),
            [self.low_ctc.pk, self.high_ctc.pk],
        )
        self.assertEqual(
            self._ordered_ids("-updated_at"),
            [self.high_ctc.pk, self.low_ctc.pk],
        )

    def test_best_match_list_accepts_new_ordering_fields(self):
        for field in ("notice_period", "-notice_period", "expected_joining"):
            ids = self._ordered_ids(field)
            self.assertEqual(len(ids), 2)

    def test_best_match_list_orders_location_alphabetically(self):
        ann = self._link_candidate(
            full_name="Ann",
            email="ann@example.com",
            current_ctc=120_000,
            current_location="Ann Arbor",
            notice_period="30 Days",
        )
        empty = self._link_candidate(
            full_name="Empty Loc",
            email="empty@example.com",
            current_ctc=90_000,
            current_location="",
            notice_period="Immediate",
        )

        asc_ids = self._ordered_ids("current_location")
        self.assertEqual(
            asc_ids,
            [ann.pk, self.low_ctc.pk, self.high_ctc.pk, empty.pk],
        )
        desc_ids = self._ordered_ids("-current_location")
        self.assertEqual(
            desc_ids,
            [self.high_ctc.pk, self.low_ctc.pk, ann.pk, empty.pk],
        )

    def test_best_match_list_filters_by_status(self):
        from apps.candidates.choices import CandidateStatus

        self.low_ctc.status = CandidateStatus.NEW
        self.low_ctc.save(update_fields=["status", "updated_at"])
        self.high_ctc.status = CandidateStatus.SHORTLISTED
        self.high_ctc.save(update_fields=["status", "updated_at"])

        r = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk), "status": "new"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        ids = [row["id"] for row in r.data["data"]["results"]]
        self.assertEqual(ids, [self.low_ctc.pk])

    def test_best_match_list_filters_by_multiple_statuses(self):
        from apps.candidates.choices import CandidateStatus

        self.low_ctc.status = CandidateStatus.NEW
        self.low_ctc.save(update_fields=["status", "updated_at"])
        self.high_ctc.status = CandidateStatus.SHORTLISTED
        self.high_ctc.save(update_fields=["status", "updated_at"])

        r = self.client.get(
            "/candidates/candidates/",
            {"best_match_job": str(self.job.pk), "status": "new,shortlisted"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        ids = sorted(row["id"] for row in r.data["data"]["results"])
        self.assertEqual(ids, sorted([self.low_ctc.pk, self.high_ctc.pk]))

