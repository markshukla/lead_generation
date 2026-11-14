"""
Bench Pool API and resume lifecycle tests.
"""

from __future__ import annotations

import tempfile
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.benchpool.models import BenchPoolCandidate
from apps.candidates.choices import CandidateSource

User = get_user_model()

TEST_MEDIA_ROOT = tempfile.mkdtemp(prefix="benchpool_test_media_")


def _txt_resume(name: str = "resume.txt", content: bytes = b"Bench pool resume body") -> SimpleUploadedFile:
    return SimpleUploadedFile(name, content, content_type="text/plain")


def _list_rows(payload):
    if isinstance(payload, dict) and "results" in payload:
        return payload["results"]
    return payload


@override_settings(
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class BenchPoolApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="benchpool-owner@example.com",
            password="testpass123",
        )
        self.other_user = User.objects.create_user(
            email="benchpool-other@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.list_url = "/benchpool/candidates/"

    def _unwrap(self, response):
        data = response.json()
        return data.get("data", data)

    def test_create_benchpool_candidate(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bench.create@example.com",
                "full_name": "Bench Create",
                "additional_information": {"bench_status": "available"},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        payload = self._unwrap(response)
        self.assertEqual(payload["primary_email"], "bench.create@example.com")
        self.assertEqual(payload["additional_information"]["bench_status"], "available")
        self.assertEqual(BenchPoolCandidate.objects.filter(primary_email="bench.create@example.com").count(), 1)

    def test_create_accepts_empty_multipart_skills_and_tags(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bench.empty-lists@example.com",
                "full_name": "Empty Lists",
                "skills": "",
                "tags": "",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        payload = self._unwrap(response)
        self.assertEqual(payload["skills"], [])
        self.assertEqual(payload["tags"], [])

    def _validation_fields(self, response) -> dict:
        body = response.json()
        return body["error"]["fields"]

    def test_create_omits_additional_information_defaults_to_empty_object(self):
        response = self.client.post(
            self.list_url,
            {"primary_email": "bench.no-extra@example.com", "full_name": "No Extra"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        self.assertEqual(self._unwrap(response)["additional_information"], {})

    def test_create_accepts_empty_multipart_additional_information(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bench.empty-extra@example.com",
                "full_name": "Empty Extra",
                "additional_information": "",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        self.assertEqual(self._unwrap(response)["additional_information"], {})

    def test_create_accepts_multipart_additional_information_json_string(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bench.extra-json@example.com",
                "full_name": "Extra Json",
                "additional_information": '{"remarks":"Available immediately","skills":["Python","Django"]}',
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        payload = self._unwrap(response)
        self.assertEqual(payload["additional_information"]["remarks"], "Available immediately")
        self.assertEqual(payload["additional_information"]["skills"], ["Python", "Django"])

    def test_create_rejects_invalid_additional_information_json(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bench.bad-json@example.com",
                "full_name": "Bad Json",
                "additional_information": "{bad",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            self._validation_fields(response)["additional_information"],
            "Enter valid JSON.",
        )

    def test_create_accepts_valid_international_phone_numbers(self):
        cases = (
            ("bench.phone.in@example.com", "+911234567890"),
            ("bench.phone.us@example.com", "+1-202-555-0100"),
            ("bench.phone.uk@example.com", "+44 7700 900123"),
            ("bench.phone.local@example.com", "9876543210"),
        )
        for email, phone in cases:
            with self.subTest(email=email, phone=phone):
                response = self.client.post(
                    self.list_url,
                    {"primary_email": email, "full_name": "Phone User", "phone": phone},
                    format="multipart",
                )
                self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
                self.assertTrue(self._unwrap(response)["phone"])

    def test_create_rejects_invalid_phone_numbers(self):
        cases = ("abc123", "123", "++++++", "phone")
        for phone in cases:
            with self.subTest(phone=phone):
                response = self.client.post(
                    self.list_url,
                    {
                        "primary_email": f"bench.bad-phone-{phone[:3]}@example.com",
                        "full_name": "Bad Phone",
                        "phone": phone,
                    },
                    format="multipart",
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(
                    self._validation_fields(response)["phone"],
                    "The phone number must be a valid national or international phone number.",
                )

    def test_create_rejects_duplicate_active_email(self):
        BenchPoolCandidate.objects.create(
            primary_email="dup@example.com",
            full_name="Existing",
            user=self.user,
        )
        response = self.client.post(
            self.list_url,
            {"primary_email": "dup@example.com", "full_name": "Duplicate"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_list_api_returns_only_visible_records(self):
        mine = BenchPoolCandidate.objects.create(
            primary_email="mine@example.com",
            full_name="Mine",
            user=self.user,
        )
        BenchPoolCandidate.objects.create(
            primary_email="theirs@example.com",
            full_name="Theirs",
            user=self.other_user,
        )
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = _list_rows(self._unwrap(response))
        ids = {row["id"] for row in payload}
        self.assertIn(mine.id, ids)
        self.assertEqual(len(ids), 1)

    def test_detail_api(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="detail@example.com",
            full_name="Detail User",
            user=self.user,
        )
        response = self.client.get(f"{self.list_url}{row.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertEqual(payload["id"], row.id)
        self.assertEqual(payload["full_name"], "Detail User")

    def test_update_benchpool_candidate(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="update@example.com",
            full_name="Before",
            user=self.user,
        )
        response = self.client.patch(
            f"{self.list_url}{row.id}/",
            {"full_name": "After", "additional_information": {"tier": "senior"}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertEqual(payload["full_name"], "After")
        self.assertEqual(payload["additional_information"]["tier"], "senior")

    def test_delete_benchpool_candidate_soft_delete(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="delete@example.com",
            full_name="Delete Me",
            user=self.user,
        )
        response = self.client.delete(f"{self.list_url}{row.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row.refresh_from_db()
        self.assertFalse(row.is_active)

    def test_other_user_cannot_access_private_record(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="private@example.com",
            full_name="Private",
            user=self.other_user,
        )
        response = self.client.get(f"{self.list_url}{row.id}/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_unauthenticated_requests_are_rejected(self):
        self.client.force_authenticate(user=None)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


@override_settings(
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=TEST_MEDIA_ROOT,
)
class BenchPoolResumeTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="benchpool-resume@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.list_url = "/benchpool/candidates/"

    def _unwrap(self, response):
        data = response.json()
        return data.get("data", data)

    def test_resume_upload_on_create(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "resume.create@example.com",
                "full_name": "Resume Create",
                "resume": _txt_resume(),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        payload = self._unwrap(response)
        self.assertTrue(payload["resume"])

    def test_resume_replace_on_update(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.replace@example.com",
            full_name="Replace",
            user=self.user,
        )
        first = self.client.patch(
            f"{self.list_url}{row.id}/",
            {"resume": _txt_resume("first.txt", b"first")},
            format="multipart",
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        row.refresh_from_db()
        original_path = row.resume.name
        storage = row.resume.storage
        with mock.patch.object(storage, "delete") as delete:
            second = self.client.patch(
                f"{self.list_url}{row.id}/",
                {"resume": _txt_resume("second.txt", b"second")},
                format="multipart",
            )
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        row.refresh_from_db()
        self.assertTrue(row.resume.name.endswith("second.txt"))
        self.assertTrue(storage.exists(original_path))
        self.assertTrue(storage.exists(row.resume.name))
        delete.assert_not_called()

    def test_resume_preview_stream(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.preview@example.com",
            full_name="Preview",
            user=self.user,
        )
        row.resume = _txt_resume()
        row.save(update_fields=["resume", "updated_at"])

        response = self.client.get(f"{self.list_url}{row.id}/resume-file/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn(b"Bench pool resume body", b"".join(response.streaming_content))

    def test_resume_preview_returns_404_when_storage_object_missing(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.missing@example.com",
            full_name="Missing Resume",
            user=self.user,
        )
        row.resume.name = "benchpool_resumes/missing-resume.txt"
        row.save(update_fields=["resume", "updated_at"])

        response = self.client.get(f"{self.list_url}{row.id}/resume-file/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertIn(
            "Resume file no longer exists in storage.",
            response.json()["error"]["message"],
        )

    def test_resume_download_zip(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.zip@example.com",
            full_name="Zip User",
            user=self.user,
        )
        row.resume = _txt_resume()
        row.save(update_fields=["resume", "updated_at"])

        response = self.client.post(
            f"{self.list_url}resumes/download/",
            {"candidate_ids": [row.id]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Content-Type"], "application/zip")

    def test_resume_delete_action(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.delete@example.com",
            full_name="Delete Resume",
            user=self.user,
        )
        row.resume = _txt_resume()
        row.save(update_fields=["resume", "updated_at"])
        original_path = row.resume.name
        storage = row.resume.storage

        with mock.patch.object(storage, "delete") as delete:
            response = self.client.delete(f"{self.list_url}{row.id}/resume/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = self._unwrap(response)
        self.assertIsNone(payload["resume"])
        row.refresh_from_db()
        self.assertFalse(row.resume)
        self.assertTrue(storage.exists(original_path))
        delete.assert_not_called()

    def test_resume_delete_via_patch_null(self):
        row = BenchPoolCandidate.objects.create(
            primary_email="resume.patchnull@example.com",
            full_name="Patch Null",
            user=self.user,
        )
        row.resume = _txt_resume()
        row.save(update_fields=["resume", "updated_at"])
        original_path = row.resume.name
        storage = row.resume.storage

        with mock.patch.object(storage, "delete") as delete:
            response = self.client.patch(
                f"{self.list_url}{row.id}/",
                {"resume": None},
                format="json",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row.refresh_from_db()
        self.assertFalse(row.resume)
        self.assertTrue(storage.exists(original_path))
        delete.assert_not_called()

    def test_invalid_resume_extension_rejected(self):
        bad = SimpleUploadedFile("resume.exe", b"bad", content_type="application/octet-stream")
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "bad.ext@example.com",
                "full_name": "Bad Ext",
                "resume": bad,
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_additional_information_must_be_object(self):
        response = self.client.post(
            self.list_url,
            {
                "primary_email": "json.bad@example.com",
                "full_name": "Json Bad",
                "additional_information": ["not", "an", "object"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        body = response.json()
        self.assertEqual(body["error"]["fields"]["additional_information"], "Must be a JSON object.")

    def test_staff_can_list_all_records(self):
        staff = User.objects.create_user(
            email="benchpool-staff@example.com",
            password="testpass123",
            is_staff=True,
        )
        BenchPoolCandidate.objects.create(
            primary_email="staff-visible@example.com",
            full_name="Staff Visible",
            user=self.user,
        )
        BenchPoolCandidate.objects.create(
            primary_email="staff-other@example.com",
            full_name="Staff Other",
            user=User.objects.create_user(email="x@example.com", password="testpass123"),
        )
        self.client.force_authenticate(user=staff)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = _list_rows(self._unwrap(response))
        emails = {row["primary_email"] for row in payload}
        self.assertIn("staff-visible@example.com", emails)
        self.assertIn("staff-other@example.com", emails)


class BenchPoolOpenApiSchemaTests(APITestCase):
    def _create_request_properties(self, path: str) -> dict:
        from drf_spectacular.generators import SchemaGenerator

        schema = SchemaGenerator().get_schema(request=None, public=True)
        return schema["paths"][path]["post"]["requestBody"]["content"]["multipart/form-data"]["schema"][
            "properties"
        ]

    def test_create_request_schema_uses_multipart_file_uploads(self):
        properties = self._create_request_properties("/benchpool/candidates/")

        self.assertEqual(properties["resume"]["format"], "binary")
        self.assertEqual(properties["offer_letter"]["format"], "binary")
        self.assertIn("additional_information", properties)
        self.assertEqual(
            properties["source"]["enum"],
            [value for value, _label in CandidateSource.choices],
        )
        self.assertIn("enum", properties["status"])

        property_names = list(properties.keys())
        self.assertEqual(property_names[-1], "additional_information")
        self.assertEqual(property_names[-2], "offer_letter")
        self.assertEqual(property_names[-3], "resume")

    def test_create_request_schema_includes_phone_and_additional_information_examples(self):
        properties = self._create_request_properties("/benchpool/candidates/")
        self.assertEqual(properties["phone"]["example"], "+911234567890")
        self.assertEqual(properties["additional_information"]["type"], "string")
        self.assertIn("remarks", properties["additional_information"]["example"])

    def test_candidate_create_schema_still_uses_multipart_file_uploads(self):
        candidate_properties = self._create_request_properties("/candidates/candidates/")
        benchpool_properties = self._create_request_properties("/benchpool/candidates/")

        self.assertEqual(candidate_properties["resume"]["format"], "binary")
        self.assertEqual(candidate_properties["offer_letter"]["format"], "binary")
        self.assertNotIn("additional_information", candidate_properties)

        shared_candidate = list(candidate_properties.keys())
        shared_benchpool = [key for key in benchpool_properties if key != "additional_information"]
        self.assertEqual(shared_benchpool, shared_candidate)
