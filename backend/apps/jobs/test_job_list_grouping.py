"""Regression tests for DB-optimized company-grouped jobs pagination."""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import connection, reset_queries
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.jobs.models import JobDescription
from apps.jobs.services.job_activity import job_company_group_key
from apps.jobs.services.job_list_grouping import paginate_company_grouped_jobs
from apps.leads.models import Lead


def _paginate_legacy(*, queryset, page: int, page_size: int):
    """Pre-optimization reference (loads all matching jobs into Python)."""
    rows = list(
        queryset.values(
            "id",
            "last_activity_at",
            "lead__company_name",
            "lead_id",
        )
    )
    grouped: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        key = job_company_group_key(
            company_name=row.get("lead__company_name"),
            lead_id=row.get("lead_id"),
            job_id=row["id"],
        )
        grouped[key].append(row)

    company_entries: list[tuple[str, list[dict], object]] = []
    for key, items in grouped.items():
        max_activity = max(
            (item["last_activity_at"] for item in items if item["last_activity_at"]),
            default=None,
        )
        company_entries.append((key, items, max_activity))

    company_entries.sort(
        key=lambda entry: (
            -(entry[2].timestamp() if entry[2] is not None else 0.0),
            entry[0].lower(),
        )
    )

    total_companies = len(company_entries)
    start = max(0, (page - 1) * page_size)
    end = start + page_size
    page_entries = company_entries[start:end]

    if not page_entries:
        return total_companies, []

    page_job_ids: set[int] = set()
    company_job_ids: dict[str, list[int]] = {}
    for key, items, _max_act in page_entries:
        ids = [item["id"] for item in items]
        company_job_ids[key] = ids
        page_job_ids.update(ids)

    jobs_by_id = {
        job.pk: job
        for job in queryset.filter(pk__in=page_job_ids).select_related(
            "lead", "lead__owner", "owner", "archived_by"
        )
    }

    results = []
    for key, _items, max_activity in page_entries:
        ids = company_job_ids[key]
        jobs = [jobs_by_id[jid] for jid in ids if jid in jobs_by_id]
        jobs.sort(
            key=lambda j: (
                -(j.last_activity_at.timestamp() if j.last_activity_at else 0.0),
                j.pk,
            )
        )
        results.append(
            {
                "company_name": key,
                "job_count": len(jobs),
                "last_activity_at": max_activity,
                "jobs": jobs,
            }
        )

    return total_companies, results


def _snapshot(groups: list[dict]) -> list[dict]:
    return [
        {
            "company_name": g["company_name"],
            "job_count": g["job_count"],
            "last_activity_at": g["last_activity_at"],
            "job_ids": [j.pk for j in g["jobs"]],
        }
        for g in groups
    ]


class JobListGroupingParityTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="grouping@test.example",
            password="testpass123",
        )
        self.now = timezone.now()

    def _job(self, *, company_name: str, email_suffix: str, activity_offset_days: int = 0, **kwargs):
        lead = Lead.objects.create(
            owner=self.user,
            first_name="C",
            last_name="Contact",
            email=f"lead-{email_suffix}@example.com",
            company_name=company_name,
        )
        job = JobDescription.objects.create(lead=lead, industry_designation=f"Role {email_suffix}", **kwargs)
        ts = self.now - timedelta(days=activity_offset_days)
        JobDescription.objects.filter(pk=job.pk).update(last_activity_at=ts, updated_at=ts)
        job.refresh_from_db()
        return job

    def test_matches_legacy_single_company_multiple_jobs(self):
        self._job(company_name="Acme", email_suffix="a1", activity_offset_days=5)
        self._job(company_name="Acme", email_suffix="a2", activity_offset_days=1)
        self._job(company_name="Beta", email_suffix="b1", activity_offset_days=2)
        qs = JobDescription.objects.filter(lead__owner=self.user)

        for page in (1, 2):
            for size in (1, 25):
                legacy_total, legacy_groups = _paginate_legacy(queryset=qs, page=page, page_size=size)
                new_total, new_groups = paginate_company_grouped_jobs(queryset=qs, page=page, page_size=size)
                self.assertEqual(legacy_total, new_total, f"page={page} size={size}")
                self.assertEqual(_snapshot(legacy_groups), _snapshot(new_groups))

    def test_same_company_name_different_clients_merge(self):
        lead_a = Lead.objects.create(
            owner=self.user,
            first_name="A",
            last_name="X",
            email="merge-a@example.com",
            company_name="SharedName",
        )
        lead_b = Lead.objects.create(
            owner=self.user,
            first_name="B",
            last_name="Y",
            email="merge-b@example.com",
            company_name="SharedName",
        )
        j1 = JobDescription.objects.create(lead=lead_a, industry_designation="J1")
        j2 = JobDescription.objects.create(lead=lead_b, industry_designation="J2")
        JobDescription.objects.filter(pk__in=[j1.pk, j2.pk]).update(last_activity_at=self.now)
        qs = JobDescription.objects.filter(pk__in=[j1.pk, j2.pk])
        total, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(total, 1)
        self.assertEqual(groups[0]["company_name"], "SharedName")
        self.assertEqual(groups[0]["job_count"], 2)

    def test_whitespace_company_name_uses_client_fallback(self):
        lead = Lead.objects.create(
            owner=self.user,
            first_name="W",
            last_name="S",
            email="ws@example.com",
            company_name="   ",
        )
        job = JobDescription.objects.create(lead=lead, industry_designation="Solo")
        qs = JobDescription.objects.filter(pk=job.pk)
        _, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(groups[0]["company_name"], f"Company {lead.pk}")

    def test_older_activity_sorts_after_newer(self):
        active = self._job(company_name="ActiveCo", email_suffix="act", activity_offset_days=0)
        quiet = self._job(company_name="QuietCo", email_suffix="q", activity_offset_days=365)
        qs = JobDescription.objects.filter(pk__in=[active.pk, quiet.pk])
        _, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(groups[0]["company_name"], "ActiveCo")
        self.assertEqual(groups[1]["company_name"], "QuietCo")

    def test_search_subset_only_includes_matching_jobs_in_company(self):
        j1 = self._job(company_name="FilterCo", email_suffix="f1", activity_offset_days=1)
        j2 = self._job(company_name="FilterCo", email_suffix="f2", activity_offset_days=2)
        qs = JobDescription.objects.filter(lead__owner=self.user, industry_designation="Role f1")
        _, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0]["job_count"], 1)
        self.assertEqual(groups[0]["jobs"][0].pk, j1.pk)

    def test_empty_queryset(self):
        qs = JobDescription.objects.filter(pk=-1)
        total, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(total, 0)
        self.assertEqual(groups, [])

    def test_page_beyond_last_returns_empty_groups_with_total(self):
        self._job(company_name="Only", email_suffix="o", activity_offset_days=0)
        qs = JobDescription.objects.filter(lead__owner=self.user)
        total, groups = paginate_company_grouped_jobs(queryset=qs, page=99, page_size=25)
        self.assertEqual(total, 1)
        self.assertEqual(groups, [])

    def test_inaccessible_jobs_excluded_from_grouping(self):
        outsider = get_user_model().objects.create_user(
            email="outsider-group@example.com",
            password="testpass123",
        )
        secret_lead = Lead.objects.create(
            owner=outsider,
            first_name="S",
            last_name="E",
            email="secret@example.com",
            company_name="SecretCo",
        )
        JobDescription.objects.create(lead=secret_lead, industry_designation="Hidden")
        visible = self._job(company_name="VisibleCo", email_suffix="v", activity_offset_days=0)
        qs = JobDescription.objects.filter(lead__owner=self.user)
        total, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        self.assertEqual(total, 1)
        names = {g["company_name"] for g in groups}
        self.assertIn("VisibleCo", names)
        self.assertNotIn("SecretCo", names)
        self.assertEqual(groups[0]["jobs"][0].pk, visible.pk)


@override_settings(DEBUG=True)
class JobListGroupingPerformanceTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="perf-group@test.example",
            password="testpass123",
        )

    def test_does_not_materialize_all_jobs_for_first_company_page(self):
        """With 1k jobs, grouped pagination should use bounded queries, not one full values() scan."""
        leads = []
        for c in range(50):
            leads.append(
                Lead(
                    owner=self.user,
                    first_name="F",
                    last_name=str(c),
                    email=f"perf-lead-{c}@example.com",
                    company_name=f"Company-{c:03d}",
                )
            )
        Lead.objects.bulk_create(leads)
        leads = list(Lead.objects.filter(owner=self.user).order_by("pk"))

        jobs = []
        now = timezone.now()
        for i, lead in enumerate(leads):
            for j in range(20):
                jobs.append(
                    JobDescription(
                        lead=lead,
                        industry_designation=f"Role {i}-{j}",
                        last_activity_at=now - timedelta(hours=i * 20 + j),
                    )
                )
        JobDescription.objects.bulk_create(jobs)
        self.assertEqual(JobDescription.objects.filter(lead__owner=self.user).count(), 1000)

        qs = JobDescription.objects.filter(lead__owner=self.user)

        reset_queries()
        t0 = time.perf_counter()
        total, groups = paginate_company_grouped_jobs(queryset=qs, page=1, page_size=25)
        elapsed_ms = (time.perf_counter() - t0) * 1000
        query_count = len(connection.queries)

        self.assertEqual(total, 50)
        self.assertEqual(len(groups), 25)
        jobs_on_page = sum(g["job_count"] for g in groups)
        self.assertEqual(jobs_on_page, 500)

        self.assertLessEqual(
            query_count,
            6,
            msg=f"Expected bounded query count, got {query_count} queries",
        )
        self.assertLess(
            elapsed_ms,
            5000,
            msg=f"Grouping 1k jobs took {elapsed_ms:.0f}ms on test hardware",
        )
