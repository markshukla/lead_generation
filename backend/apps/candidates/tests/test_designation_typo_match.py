"""Designation filter typo variants (Senior/Seniour) and trigram best-match fuzzy matching."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from apps.candidates.models import Candidate
from apps.candidates.selectors import apply_candidate_filters, get_candidate_list_queryset


class DesignationTypoMatchTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(
            email="recruiter@example.com",
            password="testpass123",
        )
        Candidate.objects.create(
            user=self.user,
            full_name="Shyam",
            primary_email="shyam.typo@example.com",
            current_title="Seniour Data Engineer",
        )
        Candidate.objects.create(
            user=self.user,
            full_name="Ram",
            primary_email="ram.typo@example.com",
            current_title="Senior Data Engineer",
        )

    def test_job_senior_matches_both_senior_and_seniour_titles(self):
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(base, {"designation": "Senior Data Engineer"})
        self.assertEqual(qs.count(), 2)

    def test_job_seniour_matches_both(self):
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(base, {"designation": "Seniour Data Engineer"})
        self.assertEqual(qs.count(), 2)


class DesignationTrigramBestMatchTests(TestCase):
    """Dynamic typos via pg_trgm when ``designation_fuzzy`` is set (best-match path)."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(
            email="recruiter.trigram@example.com",
            password="testpass123",
        )
        Candidate.objects.create(
            user=self.user,
            full_name="SenoirTypo",
            primary_email="senoir.only@example.com",
            current_title="Senoir Data Engineer",
        )

    @override_settings(
        BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD=0.28,
        BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH=8,
    )
    def test_fuzzy_matches_typo_not_in_static_wordlist(self):
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(
            base,
            {"designation": "Senior Data Engineer", "designation_fuzzy": "1"},
        )
        self.assertEqual(qs.count(), 1)

    def test_without_fuzzy_senoir_not_matched_by_icontains_only(self):
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(base, {"designation": "Senior Data Engineer"})
        self.assertEqual(qs.count(), 0)

    @override_settings(
        BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD=0.28,
        BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH=8,
    )
    def test_fuzzy_does_not_match_unrelated_title(self):
        Candidate.objects.create(
            user=self.user,
            full_name="PM",
            primary_email="pm.only@example.com",
            current_title="Product Manager",
        )
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(
            base,
            {"designation": "Senior Data Engineer", "designation_fuzzy": "1"},
        )
        self.assertEqual(qs.count(), 1)

    @override_settings(
        BEST_MATCH_DESIGNATION_TRIGRAM_THRESHOLD=0,
        BEST_MATCH_DESIGNATION_TRIGRAM_MIN_LENGTH=8,
    )
    def test_zero_threshold_disables_trigram(self):
        base = get_candidate_list_queryset(user=self.user)
        qs = apply_candidate_filters(
            base,
            {"designation": "Senior Data Engineer", "designation_fuzzy": "1"},
        )
        self.assertEqual(qs.count(), 0)
