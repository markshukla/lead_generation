"""Unit tests for range filter helper in selectors."""

from datetime import date
from decimal import Decimal

from django.test import SimpleTestCase

from apps.candidates.models import Candidate
from apps.candidates.selectors import _apply_range_filter


class ApplyRangeFilterTests(SimpleTestCase):
    def test_skips_filter_when_min_exceeds_max(self):
        qs = Candidate.objects.all()
        filtered = _apply_range_filter(
            qs,
            field="expected_joining",
            min_value=date(2026, 9, 1),
            max_value=date(2026, 8, 1),
        )
        self.assertEqual(str(filtered.query), str(qs.query))

    def test_applies_gte_and_lte_for_valid_range(self):
        qs = Candidate.objects.all()
        filtered = _apply_range_filter(
            qs,
            field="years_of_experience",
            min_value=Decimal("2"),
            max_value=Decimal("8"),
        )
        self.assertIn('"candidate"."years_of_experience" >=', str(filtered.query))
        self.assertIn('"candidate"."years_of_experience" <=', str(filtered.query))

    def test_applies_single_bound_when_other_is_none(self):
        qs = Candidate.objects.all()
        filtered = _apply_range_filter(
            qs,
            field="current_ctc",
            min_value=Decimal("5"),
            max_value=None,
        )
        self.assertIn('"candidate"."current_ctc" >=', str(filtered.query))
        self.assertNotIn('"candidate"."current_ctc" <=', str(filtered.query))
