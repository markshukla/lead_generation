from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from master.models import Location
from master.selectors import search_locations
from master.services.location_normalizer import normalize_location

User = get_user_model()


class LocationMasterTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        Location.objects.create(
            city="Bengaluru",
            state="Karnataka",
            display_label="Bengaluru, Karnataka",
            tier=1,
            aliases=["Bangalore", "bangalore", "BLR"],
        )
        Location.objects.create(
            city="Bangalore Rural",
            state="Karnataka",
            display_label="Bangalore Rural, Karnataka",
            tier=3,
            aliases=[],
        )
        Location.objects.create(
            city="Mumbai",
            state="Maharashtra",
            display_label="Mumbai, Maharashtra",
            tier=1,
            aliases=["Bombay"],
        )

    def test_search_requires_two_characters(self):
        self.assertEqual(search_locations("B"), [])
        self.assertEqual(search_locations("  "), [])

    def test_search_ranks_alias_before_partial(self):
        results = search_locations("bangalore", limit=5)
        labels = [loc.display_label for loc in results]
        self.assertEqual(labels[0], "Bengaluru, Karnataka")
        self.assertIn("Bangalore Rural, Karnataka", labels)

    def test_search_alias_code(self):
        results = search_locations("BLR", limit=5)
        labels = [loc.display_label for loc in results]
        self.assertEqual(labels[0], "Bengaluru, Karnataka")

    def test_search_prefix_match(self):
        results = search_locations("ban", limit=5)
        labels = [loc.display_label for loc in results]
        self.assertTrue(any("Bengaluru" in label for label in labels))

    def test_search_bang_returns_bengaluru(self):
        results = search_locations("bang", limit=5)
        labels = [loc.display_label for loc in results]
        self.assertEqual(labels[0], "Bengaluru, Karnataka")

    def test_normalize_alias_to_canonical(self):
        self.assertEqual(normalize_location("Bangalore"), "Bengaluru, Karnataka")
        self.assertEqual(normalize_location("  bangalore  "), "Bengaluru, Karnataka")
        self.assertEqual(normalize_location("BLR"), "Bengaluru, Karnataka")
        self.assertEqual(normalize_location("Bengaluru, Karnataka"), "Bengaluru, Karnataka")

    def test_normalize_unknown_free_text_preserved(self):
        value = "Whitefield, Bangalore"
        self.assertEqual(normalize_location(value), value)

    def test_normalize_does_not_fuzzy_correct_partial_strings(self):
        value = "Banglore Office - Whitefield"
        self.assertEqual(normalize_location(value), value)

    def test_normalize_custom_free_text_values(self):
        for value in ("Remote", "Hybrid", "Client Location", "Any location"):
            self.assertEqual(normalize_location(value), value)

    def test_normalize_empty_to_none(self):
        self.assertIsNone(normalize_location(""))
        self.assertIsNone(normalize_location(None))


class SeedIndiaLocationsCommandTests(TestCase):
    def test_seed_command_is_idempotent(self):
        out = StringIO()
        call_command("seed_india_locations", stdout=out)
        first_count = Location.objects.count()
        first_output = out.getvalue()
        self.assertIn("created", first_output)

        out = StringIO()
        call_command("seed_india_locations", stdout=out)
        second_count = Location.objects.count()
        second_output = out.getvalue()

        self.assertEqual(first_count, second_count)
        self.assertIn("unchanged", second_output)

    def test_seed_command_updates_existing_record(self):
        Location.objects.create(
            city="Bengaluru",
            state="Karnataka",
            display_label="Bengaluru, Karnataka",
            tier=3,
            aliases=["Old Alias"],
            is_active=True,
        )

        call_command("seed_india_locations", stdout=StringIO())

        location = Location.objects.get(display_label="Bengaluru, Karnataka")
        self.assertEqual(location.tier, 1)
        self.assertIn("Bangalore", location.aliases)
        self.assertNotIn("Old Alias", location.aliases)

    def test_seed_command_does_not_delete_missing_json_rows(self):
        Location.objects.create(
            city="Legacy",
            state="Legacy",
            display_label="Legacy City, Legacy",
            tier=3,
            aliases=[],
            is_active=True,
        )

        before = Location.objects.filter(display_label="Legacy City, Legacy").count()
        call_command("seed_india_locations", stdout=StringIO())
        after = Location.objects.filter(display_label="Legacy City, Legacy").count()

        self.assertEqual(before, 1)
        self.assertEqual(after, 1)


class LocationSearchApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            email="loc_tester@example.com",
            password="pass12345",
        )
        Location.objects.create(
            city="Pune",
            state="Maharashtra",
            display_label="Pune, Maharashtra",
            tier=1,
            aliases=[],
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_location_search_returns_results(self):
        response = self.client.get("/master/locations/search/", {"q": "pun", "limit": 5})
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        data = payload["data"] if isinstance(payload, dict) and "data" in payload else payload
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["label"], "Pune, Maharashtra")

    def test_location_search_empty_query_returns_empty_list(self):
        response = self.client.get("/master/locations/search/", {"q": " "})
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        data = payload["data"] if isinstance(payload, dict) and "data" in payload else payload
        self.assertEqual(data, [])

    def test_location_search_reads_seeded_db_only(self):
        Location.objects.all().delete()
        response = self.client.get("/master/locations/search/", {"q": "pun"})
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        data = payload["data"] if isinstance(payload, dict) and "data" in payload else payload
        self.assertEqual(data, [])
