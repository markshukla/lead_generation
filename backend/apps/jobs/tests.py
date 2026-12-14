from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from datetime import timedelta
import tempfile

from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from unittest import mock

from apps.jobs.constants.retention import JobSoftDeleteRetentionPolicy
from apps.jobs.job_refer_link_validation import (
    MAX_JOB_REFER_LINKS,
    MAX_JOB_REFER_LINK_LENGTH,
    normalize_job_refer_link,
    validate_job_refer_links_list,
)
from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from apps.companies.models import Company, CompanyMember, Role
from core.filters.filter_options import dedupe_filter_options
from core.storage_errors import STORAGE_CONFIGURATION_DEFAULT_MESSAGE


def _client_error(code: str):
    from botocore.exceptions import ClientError

    return ClientError(
        {"Error": {"Code": code, "Message": "test"}},
        "PutObject",
    )


class JobDescriptionListJdUrlTests(APITestCase):
    """List API returns the same presigned/absolute JD URL strategy as resume."""

    def setUp(self):
        user = get_user_model().objects.create_user(
            email="jdlist@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        lead = Lead.objects.create(
            owner=user,
            first_name="Acme",
            last_name="Recruiting",
            email="acme.jdlist@example.com",
            company_name="Acme Corp",
        )
        self.job = JobDescription.objects.create(
            lead=lead,
            industry_designation="JD URL Role",
        )
        self.job.jd_description.save(
            "spec.pdf",
            ContentFile(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"),
            save=True,
        )

    @mock.patch("apps.jobs.serializers.job_serializers.build_private_file_url")
    def test_list_returns_presigned_jd_url(self, mock_build_url):
        mock_build_url.return_value = "https://s3.example.com/presigned/jd.pdf?sig=abc"
        response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row = next(
            item for item in response.data["data"]["results"] if item["id"] == self.job.pk
        )
        self.assertEqual(row["jd_description"], "https://s3.example.com/presigned/jd.pdf?sig=abc")
        mock_build_url.assert_called()

    @mock.patch("apps.jobs.serializers.job_serializers.build_private_file_url")
    def test_retrieve_returns_same_jd_url_strategy(self, mock_build_url):
        mock_build_url.return_value = "https://s3.example.com/presigned/jd.pdf?sig=abc"
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data["data"]["jd_description"],
            "https://s3.example.com/presigned/jd.pdf?sig=abc",
        )


class JobLeadAuthorizationTests(APITestCase):
    """Users cannot attach another user's lead when creating or updating jobs."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(email="job-owner@example.com", password="testpass123")
        self.other_user = User.objects.create_user(email="job-other@example.com", password="testpass123")
        self.client.force_authenticate(user=self.user)
        self.own_lead = Lead.objects.create(
            owner=self.user,
            first_name="Own",
            last_name="Lead",
            email="own.lead@example.com",
            company_name="Own Corp",
        )
        self.foreign_lead = Lead.objects.create(
            owner=self.other_user,
            first_name="Foreign",
            last_name="Lead",
            email="foreign.lead@example.com",
            company_name="Foreign Corp",
        )
        self.job = JobDescription.objects.create(
            lead=self.own_lead,
            owner=self.user,
            industry_designation="Secure Role",
        )

    def test_create_job_rejects_foreign_lead(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {"lead": self.foreign_lead.id, "industry_designation": "Blocked", "owner_id": self.user.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_update_job_rejects_foreign_lead(self):
        response = self.client.patch(
            f"/jobs/job-descriptions/{self.job.id}/",
            {"lead": self.foreign_lead.id},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-jd-test-media-"),
)
class JobDescriptionJdFileApiTests(APITestCase):
    """GET .../jd-file/ streams the JD inline for authenticated preview fetch."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="jdfile@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        lead = Lead.objects.create(
            owner=self.user,
            first_name="Acme",
            last_name="Recruiting",
            email="acme.jdfile@example.com",
            company_name="Acme Corp",
        )
        self.job = JobDescription.objects.create(
            lead=lead,
            industry_designation="JD Preview Role",
        )
        from io import BytesIO

        from docx import Document

        document = Document()
        document.add_paragraph("Azure Data Engineer JD")
        output = BytesIO()
        document.save(output)
        self.job.jd_description.save(
            "Azure_Data_Engineer_JD.docx",
            ContentFile(output.getvalue()),
            save=True,
        )

    def test_jd_file_streams_inline_docx(self):
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("inline", response.get("Content-Disposition", "").lower())
        self.assertIn('filename="Acme-Corp-JD-Preview-Role.docx"', response.get("Content-Disposition", ""))
        self.assertEqual(
            response["Content-Type"].split(";")[0],
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

    def test_jd_file_streams_inline_txt(self):
        self.job.jd_description.save(
            "pasted-job-description.txt",
            ContentFile(b"HR Intern role summary"),
            save=True,
        )
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("inline", response.get("Content-Disposition", "").lower())
        self.assertIn('filename="Acme-Corp-JD-Preview-Role.txt"', response.get("Content-Disposition", ""))
        self.assertEqual(response["Content-Type"].split(";")[0], "text/plain")
        self.assertEqual(b"".join(response.streaming_content), b"HR Intern role summary")

    def test_jd_file_uses_client_job_designation_when_present(self):
        self.job.client_job_designation = "Software Engineer"
        self.job.save(update_fields=["client_job_designation"])
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertIn('filename="Acme-Corp-Software-Engineer.docx"', response.get("Content-Disposition", ""))

    def test_jd_file_falls_back_to_company_when_lead_company_missing(self):
        self.job.lead.company_name = ""
        self.job.lead.save(update_fields=["company_name"])
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertIn('filename="Company-JD-Preview-Role.docx"', response.get("Content-Disposition", ""))

    def test_jd_file_requires_authentication(self):
        self.client.force_authenticate(user=None)
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_jd_file_returns_404_when_field_empty(self):
        self.job.jd_description = None
        self.job.save(update_fields=["jd_description"])
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(response.data.get("success", True))
        self.assertIn(
            "No job description file is attached.",
            response.data["error"]["message"],
        )

    def test_jd_file_returns_404_when_storage_object_missing(self):
        self.job.jd_description.name = "jd_descriptions/JD_BDS_TPM_Senior_Analyst_4C.docx"
        self.job.save(update_fields=["jd_description"])
        response = self.client.get(f"/jobs/job-descriptions/{self.job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(response.data.get("success", True))
        self.assertIn(
            "Job description file no longer exists in storage.",
            response.data["error"]["message"],
        )

    def test_jd_file_returns_404_for_invalid_job_id(self):
        response = self.client.get("/jobs/job-descriptions/999999/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_create_rejects_invalid_docx_bytes(self):
        upload = SimpleUploadedFile(
            "broken.docx",
            b"not-a-valid-docx",
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.job.lead_id,
                "owner_id": self.user.pk,
                "industry_designation": "Broken JD",
                "jd_description": upload,
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("jd_description", response.data["error"]["fields"])


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-jd-lifecycle-media-"),
)
class JobDescriptionStorageLifecycleApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="jd-lifecycle@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Lifecycle",
            last_name="Client",
            email="lifecycle@example.com",
            company_name="Lifecycle Co",
        )

    def _create_job(self, *, title: str = "Lifecycle Role") -> JobDescription:
        return JobDescription.objects.create(
            lead=self.lead,
            owner=self.user,
            client_job_designation=title,
        )

    def test_patch_replacing_unique_jd_retains_old_file_and_skips_storage_delete(self):
        job = self._create_job(title="Replace Unique")
        job.jd_description.save("original.txt", ContentFile(b"old jd"), save=True)
        old_path = job.jd_description.name
        storage = job.jd_description.storage
        self.assertTrue(storage.exists(old_path))

        with mock.patch.object(storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.patch(
                    f"/jobs/job-descriptions/{job.pk}/",
                    {
                        "jd_description": SimpleUploadedFile(
                            "updated.txt",
                            b"new jd",
                            content_type="text/plain",
                        )
                    },
                    format="multipart",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        job.refresh_from_db()
        self.assertNotEqual(job.jd_description.name, old_path)
        self.assertTrue(storage.exists(old_path))
        self.assertTrue(storage.exists(job.jd_description.name))
        delete.assert_not_called()

    def test_two_jobs_upload_same_filename_get_unique_paths(self):
        first = self._create_job(title="Same Name A")
        second = self._create_job(title="Same Name B")

        response_one = self.client.patch(
            f"/jobs/job-descriptions/{first.pk}/",
            {
                "jd_description": SimpleUploadedFile(
                    "shared-name.txt",
                    b"first jd",
                    content_type="text/plain",
                )
            },
            format="multipart",
        )
        response_two = self.client.patch(
            f"/jobs/job-descriptions/{second.pk}/",
            {
                "jd_description": SimpleUploadedFile(
                    "shared-name.txt",
                    b"second jd",
                    content_type="text/plain",
                )
            },
            format="multipart",
        )
        self.assertEqual(response_one.status_code, status.HTTP_200_OK)
        self.assertEqual(response_two.status_code, status.HTTP_200_OK)

        first.refresh_from_db()
        second.refresh_from_db()
        self.assertNotEqual(first.jd_description.name, second.jd_description.name)
        self.assertTrue(first.jd_description.storage.exists(first.jd_description.name))
        self.assertTrue(second.jd_description.storage.exists(second.jd_description.name))

    def test_patch_clearing_unique_jd_retains_old_file_and_clears_jd_text(self):
        job = self._create_job(title="Clear Unique")
        job.jd_description.save("original.txt", ContentFile(b"old jd"), save=True)
        job.jd_raw_text = "Persisted JD text"
        job.save(update_fields=["jd_raw_text", "updated_at"])
        old_path = job.jd_description.name
        storage = job.jd_description.storage
        self.assertTrue(storage.exists(old_path))

        with mock.patch.object(storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.patch(
                    f"/jobs/job-descriptions/{job.pk}/",
                    {"jd_description": None},
                    format="json",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        job.refresh_from_db()
        self.assertFalse(job.jd_description)
        self.assertEqual(job.jd_raw_text, "")
        self.assertTrue(storage.exists(old_path))
        delete.assert_not_called()

    def test_patch_replacing_shared_legacy_jd_keeps_shared_object(self):
        shared_path = default_storage.save(
            "jd_descriptions/pasted-job-description.txt",
            ContentFile(b"shared legacy jd"),
        )
        job_a = self._create_job(title="Shared A")
        job_b = self._create_job(title="Shared B")
        job_a.jd_description.name = shared_path
        job_b.jd_description.name = shared_path
        job_a.save(update_fields=["jd_description", "updated_at"])
        job_b.save(update_fields=["jd_description", "updated_at"])

        with mock.patch.object(default_storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.patch(
                    f"/jobs/job-descriptions/{job_a.pk}/",
                    {
                        "jd_description": SimpleUploadedFile(
                            "replacement.txt",
                            b"replacement jd",
                            content_type="text/plain",
                        )
                    },
                    format="multipart",
                )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        job_a.refresh_from_db()
        self.assertNotEqual(job_a.jd_description.name, shared_path)
        self.assertTrue(default_storage.exists(shared_path))
        delete.assert_not_called()

        shared_response = self.client.get(f"/jobs/job-descriptions/{job_b.pk}/jd-file/")
        self.assertEqual(shared_response.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(shared_response.streaming_content), b"shared legacy jd")

    def test_jd_file_supports_existing_legacy_flat_path_when_object_exists(self):
        legacy_path = default_storage.save(
            "jd_descriptions/legacy-flat.txt",
            ContentFile(b"legacy flat jd"),
        )
        job = self._create_job(title="Legacy Flat")
        job.jd_description.name = legacy_path
        job.save(update_fields=["jd_description", "updated_at"])

        response = self.client.get(f"/jobs/job-descriptions/{job.pk}/jd-file/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(response.streaming_content), b"legacy flat jd")

    def test_patch_job_with_jd_storage_failure_returns_503_and_keeps_old_file(self):
        job = self._create_job(title="Storage Failure")
        job.jd_description.save("original.txt", ContentFile(b"old jd"), save=True)
        old_path = job.jd_description.name

        with mock.patch.object(default_storage, "save", side_effect=_client_error("NotSignedUp")):
            response = self.client.patch(
                f"/jobs/job-descriptions/{job.pk}/",
                {
                    "client_job_designation": "Should Not Persist",
                    "jd_description": SimpleUploadedFile(
                        "broken.txt",
                        b"broken",
                        content_type="text/plain",
                    ),
                },
                format="multipart",
            )

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertFalse(response.data["success"])
        self.assertEqual(response.data["error"]["message"], STORAGE_CONFIGURATION_DEFAULT_MESSAGE)
        job.refresh_from_db()
        self.assertEqual(job.client_job_designation, "Storage Failure")
        self.assertEqual(job.jd_description.name, old_path)


class JobDescriptionParseApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="jobs@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)

    def test_parse_jd_returns_autofill_fields(self):
        upload = SimpleUploadedFile(
            "backend-role.txt",
            b"""
            Job Title: Senior Backend Developer
            Location: Remote, Bangalore
            Employment Type: Full Time
            Experience: 3 to 5 years
            Salary: INR 12 to 18 LPA
            We need an immediate joiner for this remote role.
            """,
            content_type="text/plain",
        )

        response = self.client.post(
            "/jobs/job-descriptions/parse-jd/",
            {"jd_description": upload},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        fields = response.data["data"]["fields"]
        self.assertEqual(fields["client_job_designation"], "Senior Backend Developer")
        self.assertEqual(fields["industry_designation"], "Backend Developer")
        self.assertEqual(fields["job_location"], "Remote, Bangalore")
        self.assertEqual(fields["job_type"], "remote")
        self.assertEqual(fields["experience_min"], 3)
        self.assertEqual(fields["experience_max"], 5)
        self.assertEqual(fields["salary_currency"], "INR")
        self.assertEqual(fields["salary_min"], 1200000)
        self.assertEqual(fields["salary_max"], 1800000)
        self.assertIn("Remote", fields["tags"])
        self.assertEqual(fields["mandatory_skills"], [])
        self.assertEqual(fields["optional_skills"], [])
        self.assertEqual(fields["key_responsibilities"], [])

    def test_parse_jd_returns_structured_skills_and_responsibilities(self):
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd-text/",
            {
                "jd_text": """
                Job Title: Senior Backend Developer
                Mandatory Skills:
                - Python
                - Django REST Framework
                Optional Skills: AWS, Docker
                Key Responsibilities:
                - Build scalable APIs
                - Own production monitoring
                """,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        fields = response.data["data"]["fields"]
        self.assertEqual(fields["mandatory_skills"], ["Python", "Django REST Framework"])
        self.assertEqual(fields["optional_skills"], ["AWS", "Docker"])
        self.assertEqual(fields["key_responsibilities"], ["Build scalable APIs", "Own production monitoring"])

    _AZURE_LIKE_JD_TEXT = """
        Job Title: Azure Data Engineer
        Key Responsibilities:
        - Design, develop, and maintain scalable data pipelines on Azure
        - Architect and implement data lake and warehouse solutions

        - Collaborate with cross-functional teams on ETL/ELT workflows
        Required Skills & Qualifications:
        - Bachelor's or Master's degree in Computer Science, Statistics, or related field
        - Strong proficiency in SQL, Python, and PySpark
        - Experience with Azure Data Factory and Azure Synapse Analytics
        - Microsoft Certified: Azure Data Engineer Associate (preferred)
        - Understanding of modern data warehouse concepts, star/snowflake schema, ETL/ELT pipelines
        """

    def test_parse_jd_text_azure_like_layout(self):
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd-text/",
            {"jd_text": self._AZURE_LIKE_JD_TEXT},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        fields = response.data["data"]["fields"]
        self.assertGreaterEqual(len(fields["key_responsibilities"]), 3)
        self.assertIn(
            "Design, develop, and maintain scalable data pipelines on Azure",
            fields["key_responsibilities"],
        )
        self.assertIn(
            "Collaborate with cross-functional teams on ETL/ELT workflows",
            fields["key_responsibilities"],
        )
        self.assertGreaterEqual(len(fields["mandatory_skills"]), 3)
        self.assertIn(
            "Strong proficiency in SQL, Python, and PySpark",
            fields["mandatory_skills"],
        )
        self.assertTrue(fields["optional_skills"])
        self.assertTrue(
            any("preferred" in item.lower() for item in fields["optional_skills"]),
            fields["optional_skills"],
        )

    def test_parse_jd_upload_azure_like_layout(self):
        upload = SimpleUploadedFile(
            "azure-data-engineer-jd.txt",
            self._AZURE_LIKE_JD_TEXT.encode("utf-8"),
            content_type="text/plain",
        )
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd/",
            {"jd_description": upload},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        fields = response.data["data"]["fields"]
        self.assertGreaterEqual(len(fields["key_responsibilities"]), 3)
        self.assertGreaterEqual(len(fields["mandatory_skills"]), 3)
        self.assertTrue(fields["optional_skills"])
        self.assertIn(
            "Strong proficiency in SQL, Python, and PySpark",
            fields["mandatory_skills"],
        )

    @override_settings(RESUME_LLM_PROVIDER="gemini", GEMINI_API_KEY="fake-key")
    @mock.patch(
        "apps.jobs.services.jd_parser.parse_jd_with_llm",
        return_value={
            "mandatory_skills": ["Python"],
            "key_responsibilities": ["Build APIs"],
        },
    )
    def test_parse_jd_text_uses_ai_when_structured_fields_missing(self, _llm_mock):
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd-text/",
            {
                "jd_text": """
                Job Title: Backend Developer
                Location: Remote
                """,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertTrue(data["source"]["ai"])
        self.assertEqual(data["fields"]["mandatory_skills"], ["Python"])
        self.assertEqual(data["fields"]["key_responsibilities"], ["Build APIs"])

    @mock.patch("apps.jobs.services.jd_parser.parse_jd_with_llm")
    def test_parse_jd_text_skips_ai_when_rules_extract_skills(self, llm_mock):
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd-text/",
            {"jd_text": self._AZURE_LIKE_JD_TEXT},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        llm_mock.assert_not_called()
        self.assertFalse(response.data["data"]["source"]["ai"])

    def test_parse_jd_text_returns_same_shape_as_upload(self):
        body = """
        Job Title: Senior Backend Developer
        Location: Remote, Bangalore
        Employment Type: Full Time
        Experience: 3 to 5 years
        Salary: INR 12 to 18 LPA
        We need an immediate joiner for this remote role.
        """
        response = self.client.post(
            "/jobs/job-descriptions/parse-jd-text/",
            {"jd_text": body},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        fields = response.data["data"]["fields"]
        self.assertEqual(fields["client_job_designation"], "Senior Backend Developer")

    def test_parse_jd_rejects_unsupported_file_type(self):
        upload = SimpleUploadedFile(
            "backend-role.xlsx",
            b"not a supported document",
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        response = self.client.post(
            "/jobs/job-descriptions/parse-jd/",
            {"jd_description": upload},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class JobDescriptionParseDocumentUploadTests(APITestCase):
    """DOCX/PDF upload parity with resume parsing — full API flow, no parser mocks."""

    _AZURE_LIKE_JD_LINES = [
        "Job Title: Azure Data Engineer",
        "Key Responsibilities:",
        "- Design, develop, and maintain scalable data pipelines on Azure",
        "- Architect and implement data lake and warehouse solutions",
        "",
        "- Collaborate with cross-functional teams on ETL/ELT workflows",
        "Required Skills & Qualifications:",
        "- Bachelor's or Master's degree in Computer Science, Statistics, or related field",
        "- Strong proficiency in SQL, Python, and PySpark",
        "- Experience with Azure Data Factory and Azure Synapse Analytics",
        "- Microsoft Certified: Azure Data Engineer Associate (preferred)",
        "- Understanding of modern data warehouse concepts, star/snowflake schema, ETL/ELT pipelines",
    ]

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="jd-doc@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)

    @staticmethod
    def _build_docx_upload(name: str, paragraphs: list[str]) -> SimpleUploadedFile:
        from io import BytesIO

        from docx import Document

        document = Document()
        for paragraph in paragraphs:
            document.add_paragraph(paragraph)
        output = BytesIO()
        document.save(output)
        output.seek(0)
        return SimpleUploadedFile(
            name,
            output.read(),
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

    @staticmethod
    def _build_pdf_upload(name: str, lines: list[str]) -> SimpleUploadedFile:

        def _escape_pdf_text(value: str) -> str:
            return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

        ops = ["BT /F1 10 Tf 50 750 Td"]
        first = True
        for line in lines:
            if not first:
                ops.append("0 -14 Td")
            ops.append(f"({_escape_pdf_text(line)}) Tj")
            first = False
        ops.append("ET")
        stream = "\n".join(ops)
        stream_bytes = stream.encode("latin-1")
        header = (
            b"%PDF-1.4\n"
            b"1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n"
            b"2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n"
            b"3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n"
            b"4 0 obj<< /Length "
            + str(len(stream_bytes)).encode()
            + b" >>stream\n"
        )
        body = (
            stream_bytes
            + b"\nendstream\nendobj\n"
            b"5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n"
            b"xref\n0 6\n"
            b"0000000000 65535 f \n"
            b"trailer<< /Size 6 /Root 1 0 R >>\n"
            b"startxref\n0\n%%EOF\n"
        )
        return SimpleUploadedFile(name, header + body, content_type="application/pdf")

    def _assert_parse_response_shape(self, response):
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        data = response.data["data"]
        self.assertIn("fields", data)
        self.assertIn("warnings", data)
        self.assertIn("confidence", data)
        self.assertIn("source", data)
        self.assertIsInstance(data["fields"], dict)
        self.assertIsInstance(data["warnings"], list)
        self.assertIsInstance(data["confidence"], (int, float))
        self.assertTrue(data["source"]["rules"])
        for key in ("mandatory_skills", "optional_skills", "key_responsibilities"):
            value = data["fields"].get(key, [])
            self.assertIsInstance(value, list, msg=key)

    def _post_parse_jd(self, upload: SimpleUploadedFile):
        return self.client.post(
            "/jobs/job-descriptions/parse-jd/",
            {"jd_description": upload},
            format="multipart",
        )

    def test_parse_jd_docx_azure_like_layout(self):
        upload = self._build_docx_upload("azure-jd.docx", self._AZURE_LIKE_JD_LINES)
        response = self._post_parse_jd(upload)
        self._assert_parse_response_shape(response)
        fields = response.data["data"]["fields"]
        self.assertGreaterEqual(len(fields["key_responsibilities"]), 3)
        self.assertIn(
            "Design, develop, and maintain scalable data pipelines on Azure",
            fields["key_responsibilities"],
        )
        self.assertGreaterEqual(len(fields["mandatory_skills"]), 3)
        self.assertIn(
            "Strong proficiency in SQL, Python, and PySpark",
            fields["mandatory_skills"],
        )
        self.assertTrue(fields["optional_skills"])
        self.assertFalse(response.data["data"]["source"]["ai"])

    def test_parse_jd_pdf_azure_like_layout(self):
        upload = self._build_pdf_upload("azure-jd.pdf", self._AZURE_LIKE_JD_LINES)
        response = self._post_parse_jd(upload)
        self._assert_parse_response_shape(response)
        fields = response.data["data"]["fields"]
        self.assertGreaterEqual(len(fields["key_responsibilities"]), 1)
        self.assertGreaterEqual(len(fields["mandatory_skills"]), 1)
        self.assertIsInstance(fields["optional_skills"], list)
        self.assertFalse(response.data["data"]["source"]["ai"])

    def test_parse_jd_docx_blank_line_and_long_bullets(self):
        paragraphs = [
            "Job Title: Platform Engineer",
            "Key Responsibilities:",
            "- Design, develop, and maintain scalable data pipelines on Azure including lakehouse ingestion, batch and streaming workloads, and observability dashboards for production operations teams",
            "",
            "- Collaborate with cross-functional teams on ETL/ELT workflows",
            "Required Skills and Qualifications:",
            "- Strong proficiency in SQL, Python, and PySpark",
            "",
            "- Experience with Azure Data Factory and Azure Synapse Analytics",
        ]
        upload = self._build_docx_upload("platform.docx", paragraphs)
        response = self._post_parse_jd(upload)
        self._assert_parse_response_shape(response)
        fields = response.data["data"]["fields"]
        self.assertGreaterEqual(len(fields["key_responsibilities"]), 2)
        self.assertGreaterEqual(len(fields["mandatory_skills"]), 2)

    def test_parse_jd_docx_inline_optional_headings(self):
        paragraphs = [
            "Job Title: Backend Developer",
            "Required Skills:",
            "- Python",
            "- Django REST Framework",
            "Optional Skills: AWS, Docker",
            "Nice to Have:",
            "- Kubernetes",
            "Responsibilities:",
            "- Build scalable APIs",
            "- Own production monitoring",
        ]
        upload = self._build_docx_upload("backend-jd.docx", paragraphs)
        response = self._post_parse_jd(upload)
        self._assert_parse_response_shape(response)
        fields = response.data["data"]["fields"]
        self.assertIn("Python", fields["mandatory_skills"])
        self.assertTrue(fields["optional_skills"])
        self.assertIn("Build scalable APIs", fields["key_responsibilities"])


class JobDescriptionClientJobIdApiTests(APITestCase):
    """client_job_id is optional; auto-allocated per client company on create; unique within company scope."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="jobref@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead_a = Lead.objects.create(
            owner=self.user,
            first_name="Alex",
            last_name="Acme",
            email="alex@acme-client.com",
            company_name="Acme Corp",
            company_domain="acme.com",
        )
        self.lead_b = Lead.objects.create(
            owner=self.user,
            first_name="Blake",
            last_name="Acme",
            email="blake@acme-client.com",
            company_name="Acme Corp",
            company_domain="acme.com",
        )
        self.lead_solo = Lead.objects.create(
            owner=self.user,
            first_name="Sam",
            last_name="Solo",
            email="sam@personal.example",
            company_name="",
            company_domain="",
        )

    def _create_payload(self, **fields):
        payload = {"owner_id": self.user.pk}
        payload.update(fields)
        return payload

    def test_create_without_client_job_id_assigns_sequential_ids_per_client_company(self):
        r1 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk),
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertTrue(r1.data["success"])
        self.assertEqual(r1.data["data"]["client_job_id"], 1)

        r2 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_b.pk),
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.data["data"]["client_job_id"], 2)

    def test_manual_client_job_id_supported_and_auto_fills_after_high_manual_id(self):
        r_manual = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk, client_job_id=900),
            format="json",
        )
        self.assertEqual(r_manual.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r_manual.data["data"]["client_job_id"], 900)

        r_auto = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_b.pk),
            format="json",
        )
        self.assertEqual(r_auto.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r_auto.data["data"]["client_job_id"], 901)

    def test_duplicate_client_job_id_same_company_rejected_across_leads(self):
        JobDescription.objects.create(
            lead=self.lead_a,
            owner=self.user,
            client_job_id=4242,
            industry_designation="Existing",
        )
        r = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_b.pk, client_job_id=4242),
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(r.data["success"])
        self.assertIn("client_job_id", r.data["error"]["fields"])

    def test_different_client_companies_can_reuse_same_numeric_ref(self):
        other = Lead.objects.create(
            owner=self.user,
            first_name="Zed",
            last_name="Zulu",
            email="zed@otherco.example",
            company_name="Other Co",
            company_domain="otherco.example",
        )
        self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk, client_job_id=55),
            format="json",
        )
        r = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=other.pk, client_job_id=55),
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r.data["data"]["client_job_id"], 55)

    def test_unscoped_lead_allocates_per_lead_only(self):
        r1 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_solo.pk),
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r1.data["data"]["client_job_id"], 1)
        # Second contact at same "unknown" company: new lead with empty company → independent sequence
        lead_solo_2 = Lead.objects.create(
            owner=self.user,
            first_name="Sue",
            last_name="Solo2",
            email="sue2@personal.example",
            company_name="",
            company_domain="",
        )
        r2 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=lead_solo_2.pk),
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.data["data"]["client_job_id"], 1)

    def test_auto_allocation_skips_soft_deleted_client_job_id(self):
        from apps.jobs.services.job_service import delete_job

        r1 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk, industry_designation="First"),
            format="json",
        )
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r1.data["data"]["client_job_id"], 1)

        first_job = JobDescription.objects.get(pk=r1.data["data"]["id"])
        delete_job(instance=first_job, user=self.user)

        r2 = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk, industry_designation="Second"),
            format="json",
        )
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.data["data"]["client_job_id"], 2)

    def test_manual_client_job_id_rejects_soft_deleted_collision_with_400(self):
        from apps.jobs.services.job_service import delete_job

        job = JobDescription.objects.create(
            lead=self.lead_a,
            owner=self.user,
            client_job_id=77,
            industry_designation="Deleted Job",
        )
        delete_job(instance=job, user=self.user)

        r = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(lead=self.lead_a.pk, client_job_id=77),
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(r.data["success"])
        self.assertIn("client_job_id", r.data["error"]["fields"])


class JobDescriptionClientJobIdUnitTests(SimpleTestCase):
    """DB-free unit tests verifying soft-deleted jobs are included in client_job_id checks."""

    def test_job_qs_same_client_company_uses_all_objects_when_include_deleted(self):
        from apps.jobs.selectors import job_qs_same_client_company

        lead = Lead(id=10, company_domain="acme.com", company_name="Acme")
        with mock.patch.object(JobDescription, "all_objects") as mock_all, mock.patch.object(
            JobDescription, "objects"
        ) as mock_active:
            job_qs_same_client_company(lead=lead, include_deleted=True)
            mock_all.filter.assert_called_once_with(lead__company_domain__iexact="acme.com")
            mock_active.filter.assert_not_called()

    def test_allocate_client_job_id_for_lead_requests_include_deleted(self):
        from apps.jobs.services.job_service import allocate_client_job_id_for_lead

        lead = Lead(id=10, company_domain="acme.com", company_name="Acme")
        fake_qs = mock.Mock()
        fake_qs.aggregate.return_value = {"m": 4}
        fake_qs.filter.return_value.exists.return_value = False

        with mock.patch(
            "apps.jobs.services.job_service._lock_leads_for_client_job_id_allocation"
        ), mock.patch(
            "apps.jobs.services.job_service.job_selectors.job_qs_same_client_company",
            return_value=fake_qs,
        ) as mock_qs:
            allocated = allocate_client_job_id_for_lead(lead)

        self.assertEqual(allocated, 5)
        mock_qs.assert_called_once_with(lead=lead, include_deleted=True)

    def test_create_job_manual_duplicate_locks_and_raises_validation_error_without_upload(self):
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from apps.jobs.services.job_service import _create_job_in_tx

        lead = Lead(id=10, company_domain="acme.com", company_name="Acme")
        conflict_qs = mock.Mock()
        conflict_qs.filter.return_value.exists.return_value = True

        with mock.patch(
            "apps.jobs.services.job_service._lock_leads_for_client_job_id_allocation"
        ) as mock_lock, mock.patch(
            "apps.jobs.services.job_service.job_selectors.job_qs_same_client_company",
            return_value=conflict_qs,
        ) as mock_qs, mock.patch(
            "apps.jobs.services.job_service.JobDescription.objects.create"
        ) as mock_create:
            with self.assertRaises(DRFValidationError) as ctx:
                _create_job_in_tx.__wrapped__(
                    validated_data={
                        "lead": lead,
                        "client_job_id": 77,
                        "jd_description": SimpleUploadedFile("jd.txt", b"hello", content_type="text/plain"),
                    }
                )

        mock_lock.assert_called_once_with(lead)
        mock_qs.assert_called_once_with(lead=lead, include_deleted=True)
        mock_create.assert_not_called()
        self.assertIn("client_job_id", ctx.exception.detail)

    def test_create_job_auto_retries_on_integrity_error_outside_atomic_transaction(self):
        from django.db import IntegrityError
        from apps.jobs.services.job_service import create_job

        lead = Lead(id=10, company_domain="acme.com", company_name="Acme")
        expected_job = JobDescription(id=99, lead=lead, client_job_id=2)

        with mock.patch(
            "apps.jobs.services.job_service._create_job_in_tx",
            side_effect=[
                IntegrityError('duplicate key value violates unique constraint "job_descriptions_lead_id_client_job_id"'),
                expected_job,
            ],
        ) as mock_tx:
            job = create_job(validated_data={"lead": lead})

        self.assertIs(job, expected_job)
        self.assertEqual(mock_tx.call_count, 2)

    def test_serializer_validate_skips_company_cid_check_when_lead_and_cid_unchanged(self):
        from apps.jobs.serializers.job_serializers import JobDescriptionCreateUpdateSerializer

        lead = Lead(id=10, company_domain="tantronics.com", company_name="Tantronics")
        instance = JobDescription(id=55, lead=lead, client_job_id=1)

        with mock.patch(
            "apps.jobs.serializers.job_serializers.lead_selectors.get_lead_write_queryset",
            return_value=Lead.objects.none(),
        ), mock.patch(
            "apps.jobs.serializers.job_serializers.job_selectors.job_qs_same_client_company"
        ) as mock_qs:
            serializer = JobDescriptionCreateUpdateSerializer(instance=instance)
            attrs_partial = serializer.validate({"next_actions": ["Follow up"]})
            self.assertEqual(attrs_partial["next_actions"], ["Follow up"])

            attrs_same_values = serializer.validate(
                {"lead": lead, "client_job_id": 1, "status": "open"}
            )
            self.assertEqual(attrs_same_values["status"], "open")

        mock_qs.assert_not_called()

    def test_serializer_validate_checks_company_cid_when_cid_or_lead_changed(self):
        from rest_framework import serializers as drf_serializers
        from apps.jobs.serializers.job_serializers import JobDescriptionCreateUpdateSerializer

        lead_a = Lead(id=10, company_domain="tantronics.com", company_name="Tantronics")
        lead_b = Lead(id=11, company_domain="tantronics.com", company_name="Tantronics")
        instance = JobDescription(id=55, lead=lead_a, client_job_id=1)

        conflict_qs = mock.Mock()
        conflict_qs.filter.return_value.exclude.return_value.exists.return_value = True

        with mock.patch(
            "apps.jobs.serializers.job_serializers.lead_selectors.get_lead_write_queryset",
            return_value=Lead.objects.none(),
        ), mock.patch(
            "apps.jobs.serializers.job_serializers.job_selectors.job_qs_same_client_company",
            return_value=conflict_qs,
        ) as mock_qs:
            serializer = JobDescriptionCreateUpdateSerializer(instance=instance)

            with self.assertRaises(drf_serializers.ValidationError) as ctx_cid:
                serializer.validate({"client_job_id": 2})
            self.assertIn("client_job_id", ctx_cid.exception.detail)

            with self.assertRaises(drf_serializers.ValidationError) as ctx_lead:
                serializer.validate({"lead": lead_b})
            self.assertIn("client_job_id", ctx_lead.exception.detail)

        self.assertEqual(mock_qs.call_count, 2)


class JobDescriptionPostgresConcurrencyTests(TestCase.__bases__[0]):
    """Isolated PostgreSQL concurrency tests for manual & automatic client_job_id allocation."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="concurrent-jobs@example.com",
            password="testpass123",
        )
        self.lead_a = Lead.objects.create(
            owner=self.user,
            first_name="Alice",
            last_name="Acme",
            email="alice.concurrent@acme.example",
            company_name="Acme Concurrent",
            company_domain="acme-concurrent.example",
        )
        self.lead_b = Lead.objects.create(
            owner=self.user,
            first_name="Bob",
            last_name="Acme",
            email="bob.concurrent@acme.example",
            company_name="Acme Concurrent",
            company_domain="acme-concurrent.example",
        )

    def _run_concurrently(self, callables):
        import threading
        from django.db import connections

        barrier = threading.Barrier(len(callables))
        results = [None] * len(callables)
        errors = [None] * len(callables)

        def _worker(idx, fn):
            try:
                barrier.wait(timeout=5)
                results[idx] = fn()
            except Exception as exc:
                errors[idx] = exc
            finally:
                connections.close_all()

        threads = [threading.Thread(target=_worker, args=(i, fn)) for i, fn in enumerate(callables)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=15)
        return results, errors

    def test_concurrent_automatic_job_creations(self):
        from apps.jobs.services.job_service import create_job

        results, errors = self._run_concurrently(
            [
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "industry_designation": "Auto 1"}),
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "industry_designation": "Auto 2"}),
            ]
        )
        self.assertEqual(errors, [None, None])
        self.assertEqual({r.client_job_id for r in results}, {1, 2})

    def test_concurrent_manual_duplicate_submissions_return_validation_error(self):
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from apps.jobs.services.job_service import create_job

        results, errors = self._run_concurrently(
            [
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "client_job_id": 77}),
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "client_job_id": 77}),
            ]
        )
        successes = [r for r in results if r is not None]
        failures = [e for e in errors if e is not None]
        self.assertEqual(len(successes), 1)
        self.assertEqual(len(failures), 1)
        self.assertIsInstance(failures[0], DRFValidationError)
        self.assertIn("client_job_id", failures[0].detail)

    def test_concurrent_manual_vs_automatic_job_creation(self):
        from apps.jobs.services.job_service import create_job

        results, errors = self._run_concurrently(
            [
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "client_job_id": 1}),
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user, "industry_designation": "Auto"}),
            ]
        )
        self.assertEqual(errors, [None, None])
        self.assertEqual({r.client_job_id for r in results}, {1, 2})

    def test_concurrent_different_leads_same_client_company(self):
        from apps.jobs.services.job_service import create_job

        results, errors = self._run_concurrently(
            [
                lambda: create_job(validated_data={"lead": self.lead_a, "owner": self.user}),
                lambda: create_job(validated_data={"lead": self.lead_b, "owner": self.user}),
            ]
        )
        self.assertEqual(errors, [None, None])
        self.assertEqual({r.client_job_id for r in results}, {1, 2})

    def test_failed_job_creation_does_not_leave_untracked_storage_file(self):
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from apps.jobs.services.job_service import create_job

        create_job(validated_data={"lead": self.lead_a, "owner": self.user, "client_job_id": 50})
        with mock.patch.object(default_storage, "save") as mock_save:
            with self.assertRaises(DRFValidationError):
                create_job(
                    validated_data={
                        "lead": self.lead_a,
                        "owner": self.user,
                        "client_job_id": 50,
                        "jd_description": SimpleUploadedFile("orphan.txt", b"should not upload", content_type="text/plain"),
                    }
                )
        mock_save.assert_not_called()


class JobDescriptionStructuredFieldsApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="structured-jd@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Structured",
            last_name="Client",
            email="structured@example.com",
            company_name="Structured Co",
        )

    def _create_payload(self, **fields):
        payload = {"owner_id": self.user.pk}
        payload.update(fields)
        return payload

    def test_create_accepts_structured_jd_arrays(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(
                lead=self.lead.pk,
                client_job_designation="Backend Engineer",
                mandatory_skills=["Python", "Django"],
                optional_skills=["AWS"],
                key_responsibilities=["Build APIs", "Improve observability"],
            ),
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["mandatory_skills"], ["Python", "Django"])
        self.assertEqual(data["optional_skills"], ["AWS"])
        self.assertEqual(data["key_responsibilities"], ["Build APIs", "Improve observability"])
        job = JobDescription.objects.get(lead=self.lead, client_job_designation="Backend Engineer")
        self.assertEqual(job.mandatory_skills, ["Python", "Django"])

    def test_create_defaults_structured_jd_arrays_to_empty_lists(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            self._create_payload(
                lead=self.lead.pk,
                client_job_designation="Empty Arrays Role",
            ),
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["mandatory_skills"], [])
        self.assertEqual(data["optional_skills"], [])
        self.assertEqual(data["key_responsibilities"], [])

    def test_update_accepts_empty_arrays(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=100,
            client_job_designation="Structured Role",
            mandatory_skills=["Python"],
            optional_skills=["AWS"],
            key_responsibilities=["Build APIs"],
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {
                "mandatory_skills": [],
                "optional_skills": [],
                "key_responsibilities": [],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertEqual(data["mandatory_skills"], [])
        self.assertEqual(data["optional_skills"], [])
        self.assertEqual(data["key_responsibilities"], [])
        job.refresh_from_db()
        self.assertEqual(job.mandatory_skills, [])

    def test_list_and_detail_serialize_structured_jd_arrays(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=101,
            client_job_designation="Serialized Role",
            mandatory_skills=["Python"],
            optional_skills=[],
            key_responsibilities=["Ship features"],
        )

        list_response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        row = next(item for item in list_response.data["data"]["results"] if item["id"] == job.pk)
        self.assertEqual(row["mandatory_skills"], ["Python"])
        self.assertEqual(row["optional_skills"], [])
        self.assertEqual(row["key_responsibilities"], ["Ship features"])

        detail_response = self.client.get(f"/jobs/job-descriptions/{job.pk}/")
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_response.data["data"]["mandatory_skills"], ["Python"])


class JobDescriptionWorkspaceNotesApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="workspace-notes@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Workspace",
            last_name="Client",
            email="workspace@example.com",
            company_name="Workspace Co",
        )

    def test_create_and_detail_return_workspace_note_arrays(self):
        timeline = [
            "17 Jul - 3 candidates shortlisted",
            "17 Jul - 2 screenings completed",
        ]
        actions = [
            "Schedule 2 pending screenings",
            "Follow up with Harsh",
        ]
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Workspace Role",
                "activity_timeline": timeline,
                "next_actions": actions,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["activity_timeline"], timeline)
        self.assertEqual(data["next_actions"], actions)

        job = JobDescription.objects.get(pk=data["id"])
        self.assertEqual(job.activity_timeline, timeline)
        self.assertEqual(job.next_actions, actions)

        detail_response = self.client.get(f"/jobs/job-descriptions/{job.pk}/")
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        detail = detail_response.data["data"]
        self.assertEqual(detail["activity_timeline"], timeline)
        self.assertEqual(detail["next_actions"], actions)

    def test_create_defaults_workspace_note_arrays_to_empty_lists(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Empty Notes Role",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["activity_timeline"], [])
        self.assertEqual(data["next_actions"], [])

    def test_patch_updates_workspace_note_arrays(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=200,
            client_job_designation="Notes Role",
            activity_timeline=["Old timeline"],
            next_actions=["Old action"],
        )

        updated_timeline = ["16 Jul - Client feedback received"]
        updated_actions = ["Submit 3 profiles by EOD"]
        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {
                "activity_timeline": updated_timeline,
                "next_actions": updated_actions,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertEqual(data["activity_timeline"], updated_timeline)
        self.assertEqual(data["next_actions"], updated_actions)
        job.refresh_from_db()
        self.assertEqual(job.activity_timeline, updated_timeline)
        self.assertEqual(job.next_actions, updated_actions)

    def test_patch_omitted_field_preserves_existing_workspace_notes(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=201,
            client_job_designation="Preserve Notes Role",
            activity_timeline=["Keep me"],
            next_actions=["Keep this too"],
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {"client_job_designation": "Renamed Role"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        job.refresh_from_db()
        self.assertEqual(job.activity_timeline, ["Keep me"])
        self.assertEqual(job.next_actions, ["Keep this too"])

    def test_patch_next_actions_succeeds_when_sibling_lead_shares_client_job_id(self):
        lead_a = Lead.objects.create(
            owner=self.user,
            first_name="Alice",
            last_name="One",
            email="alice@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics.example",
        )
        lead_b = Lead.objects.create(
            owner=self.user,
            first_name="Bob",
            last_name="Two",
            email="bob@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics.example",
        )
        job_a = JobDescription.objects.create(
            lead=lead_a,
            owner=self.user,
            client_job_id=1,
            client_job_designation="Lead AI",
        )
        JobDescription.objects.create(
            lead=lead_b,
            owner=self.user,
            client_job_id=1,
            client_job_designation="ML Engineer",
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job_a.pk}/",
            {"next_actions": ["Do not accept JNTU candidates"]},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        job_a.refresh_from_db()
        self.assertEqual(job_a.next_actions, ["Do not accept JNTU candidates"])

    def test_patch_changing_client_job_id_to_company_duplicate_still_rejected(self):
        lead_a = Lead.objects.create(
            owner=self.user,
            first_name="Alice",
            last_name="One",
            email="alice2@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics2.example",
        )
        lead_b = Lead.objects.create(
            owner=self.user,
            first_name="Bob",
            last_name="Two",
            email="bob2@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics2.example",
        )
        job_a = JobDescription.objects.create(
            lead=lead_a,
            owner=self.user,
            client_job_id=1,
            client_job_designation="Lead AI",
        )
        JobDescription.objects.create(
            lead=lead_b,
            owner=self.user,
            client_job_id=2,
            client_job_designation="ML Engineer",
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job_a.pk}/",
            {"client_job_id": 2},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("client_job_id", response.data["error"]["fields"])

    def test_patch_changing_lead_with_conflicting_client_job_id_still_rejected(self):
        lead_a = Lead.objects.create(
            owner=self.user,
            first_name="Alice",
            last_name="One",
            email="alice3@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics3.example",
        )
        lead_b = Lead.objects.create(
            owner=self.user,
            first_name="Bob",
            last_name="Two",
            email="bob3@tantronics.example",
            company_name="Tantronics",
            company_domain="tantronics3.example",
        )
        other_company_lead = Lead.objects.create(
            owner=self.user,
            first_name="Other",
            last_name="Co",
            email="other@other3.example",
            company_name="Other Co",
            company_domain="other3.example",
        )
        job_other = JobDescription.objects.create(
            lead=other_company_lead,
            owner=self.user,
            client_job_id=5,
            client_job_designation="Lead AI",
        )
        JobDescription.objects.create(
            lead=lead_b,
            owner=self.user,
            client_job_id=5,
            client_job_designation="ML Engineer",
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job_other.pk}/",
            {"lead": lead_a.pk},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("client_job_id", response.data["error"]["fields"])


class JobReferLinkValidationUnitTests(TestCase):
    def test_normalize_bare_domain(self):
        self.assertEqual(
            normalize_job_refer_link("linkedin.com/jobs/123"),
            "https://linkedin.com/jobs/123",
        )

    def test_accepts_http_and_https(self):
        self.assertEqual(normalize_job_refer_link("http://example.com"), "http://example.com")
        self.assertEqual(normalize_job_refer_link("https://example.com"), "https://example.com")

    def test_rejects_unsupported_schemes(self):
        for bad in (
            "ftp://example.com",
            "mailto:test@example.com",
            "javascript:alert(1)",
            "data:text/html,abc",
            "file:///etc/passwd",
            "blob:https://example.com/u",
            "ws://example.com",
            "wss://example.com",
        ):
            with self.subTest(url=bad):
                with self.assertRaises(ValueError):
                    normalize_job_refer_link(bad)

    def test_deduplicates_case_and_trailing_slash(self):
        result = validate_job_refer_links_list(
            [
                "https://Example.com/jobs/1",
                "https://example.com/jobs/1/",
                "https://EXAMPLE.com/jobs/1",
            ]
        )
        self.assertEqual(result, ["https://example.com/jobs/1"])

    def test_trims_whitespace(self):
        result = validate_job_refer_links_list(["  https://example.com/jobs/1  "])
        self.assertEqual(result, ["https://example.com/jobs/1"])

    def test_rejects_empty_string(self):
        with self.assertRaises(ValueError):
            validate_job_refer_links_list([""])

    def test_rejects_null_list(self):
        self.assertEqual(validate_job_refer_links_list(None), [])

    def test_rejects_nested_array(self):
        with self.assertRaises(ValueError):
            validate_job_refer_links_list([["https://example.com"]])

    def test_rejects_non_string(self):
        with self.assertRaises(ValueError):
            validate_job_refer_links_list([123])

    def test_rejects_max_links_exceeded(self):
        urls = [f"https://example.com/job/{i}" for i in range(MAX_JOB_REFER_LINKS + 1)]
        with self.assertRaises(ValueError) as ctx:
            validate_job_refer_links_list(urls)
        self.assertIn(str(MAX_JOB_REFER_LINKS), str(ctx.exception))

    def test_rejects_very_long_url(self):
        long_url = "https://example.com/" + ("a" * MAX_JOB_REFER_LINK_LENGTH)
        with self.assertRaises(ValueError):
            normalize_job_refer_link(long_url)

    def test_model_clean_normalizes_links(self):
        job = JobDescription(
            lead=self.lead_placeholder(),
            client_job_id=9001,
            client_job_designation="Model Clean",
            job_refer_links=["Example.com/jobs/1"],
        )
        job.clean()
        self.assertEqual(job.job_refer_links, ["https://example.com/jobs/1"])

    def lead_placeholder(self):
        user = get_user_model().objects.create_user(
            email="model-clean@example.com",
            password="testpass123",
        )
        return Lead.objects.create(
            owner=user,
            first_name="Model",
            last_name="Clean",
            email="model@example.com",
            company_name="Model Co",
        )


class JobReferLinksApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="refer-links@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Refer",
            last_name="Client",
            email="refer@example.com",
            company_name="Refer Co",
        )

    def test_create_accepts_job_refer_links(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Refer Links Role",
                "job_refer_links": [
                    "https://linkedin.com/jobs/123",
                    "https://acme.com/careers/senior-dev",
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(
            data["job_refer_links"],
            [
                "https://linkedin.com/jobs/123",
                "https://acme.com/careers/senior-dev",
            ],
        )
        job = JobDescription.objects.get(lead=self.lead, client_job_designation="Refer Links Role")
        self.assertEqual(job.job_refer_links, data["job_refer_links"])

    def test_create_normalizes_bare_domain(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Bare Domain Role",
                "job_refer_links": ["linkedin.com/jobs/123"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            response.data["data"]["job_refer_links"],
            ["https://linkedin.com/jobs/123"],
        )

    def test_create_accepts_http_url(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "HTTP Role",
                "job_refer_links": ["http://example.com/jobs/1"],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["job_refer_links"], ["http://example.com/jobs/1"])

    def test_create_deduplicates_case_and_trailing_slash(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Dedup Role",
                "job_refer_links": [
                    "https://Example.com/jobs/1",
                    "https://example.com/jobs/1/",
                ],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["job_refer_links"], ["https://example.com/jobs/1"])

    def test_create_rejects_unsupported_schemes(self):
        for bad in (
            "ftp://example.com",
            "mailto:test@example.com",
            "javascript:alert(1)",
            "data:text/html,abc",
            "file:///etc/passwd",
            "blob:https://example.com/u",
            "ws://example.com",
            "wss://example.com",
        ):
            with self.subTest(url=bad):
                response = self.client.post(
                    "/jobs/job-descriptions/",
                    {
                        "lead": self.lead.pk,
                        "owner_id": self.user.pk,
                        "client_job_designation": f"Bad {bad[:12]}",
                        "job_refer_links": [bad],
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_rejects_max_links_exceeded(self):
        urls = [f"https://example.com/job/{i}" for i in range(MAX_JOB_REFER_LINKS + 1)]
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Too Many Links",
                "job_refer_links": urls,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_rejects_null_job_refer_links(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Null Links",
                "job_refer_links": None,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_rejects_nested_array(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Nested Links",
                "job_refer_links": [["https://example.com"]],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_rejects_non_string_value(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Non String Links",
                "job_refer_links": [123],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_rejects_very_long_url(self):
        long_url = "https://example.com/" + ("a" * MAX_JOB_REFER_LINK_LENGTH)
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Long URL Role",
                "job_refer_links": [long_url],
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_create_with_multipart_job_refer_links(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Multipart Links",
                "job_refer_links": [
                    "linkedin.com/jobs/1",
                    "https://company.example.com/careers",
                ],
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            response.data["data"]["job_refer_links"],
            [
                "https://linkedin.com/jobs/1",
                "https://company.example.com/careers",
            ],
        )

    def test_outsider_cannot_patch_job_refer_links(self):
        outsider = get_user_model().objects.create_user(
            email="refer-outsider@example.com",
            password="testpass123",
        )
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=203,
            client_job_designation="Protected Links Role",
            job_refer_links=["https://example.com/job"],
        )
        self.client.force_authenticate(user=outsider)
        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {"job_refer_links": ["https://evil.example.com"]},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        job.refresh_from_db()
        self.assertEqual(job.job_refer_links, ["https://example.com/job"])

    def test_archive_and_restore_preserve_job_refer_links(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=204,
            client_job_designation="Archive Links Role",
            job_refer_links=["https://example.com/job"],
        )
        archive_response = self.client.post(f"/jobs/job-descriptions/{job.pk}/archive/")
        self.assertEqual(archive_response.status_code, status.HTTP_200_OK)
        restore_response = self.client.post(f"/jobs/job-descriptions/{job.pk}/restore/")
        self.assertEqual(restore_response.status_code, status.HTTP_200_OK)
        job.refresh_from_db()
        self.assertEqual(job.job_refer_links, ["https://example.com/job"])

    def test_patch_omitted_field_preserves_existing_links(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=205,
            client_job_designation="Preserve Links Role",
            job_refer_links=["https://example.com/job"],
        )
        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {"job_location": "Remote"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        job.refresh_from_db()
        self.assertEqual(job.job_refer_links, ["https://example.com/job"])

    def test_create_defaults_job_refer_links_to_empty_list(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "No Refer Links",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["job_refer_links"], [])

    def test_create_rejects_invalid_job_refer_link(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "owner_id": self.user.pk,
                "client_job_designation": "Bad Link Role",
                "job_refer_links": ["not-a-url"],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("job_refer_links", response.data["error"]["fields"])

    def test_patch_replaces_job_refer_links(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=200,
            client_job_designation="Patch Links Role",
            job_refer_links=["https://old.example.com/job"],
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {
                "job_refer_links": [
                    "https://linkedin.com/jobs/999",
                    "https://company.example.com/careers",
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data["data"]["job_refer_links"],
            [
                "https://linkedin.com/jobs/999",
                "https://company.example.com/careers",
            ],
        )
        job.refresh_from_db()
        self.assertEqual(job.job_refer_links, response.data["data"]["job_refer_links"])

    def test_patch_clears_job_refer_links(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=201,
            client_job_designation="Clear Links Role",
            job_refer_links=["https://example.com/job"],
        )

        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {"job_refer_links": []},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["data"]["job_refer_links"], [])
        job.refresh_from_db()
        self.assertEqual(job.job_refer_links, [])

    def test_list_and_detail_serialize_job_refer_links(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=202,
            client_job_designation="Serialized Links Role",
            job_refer_links=["https://linkedin.com/jobs/1"],
        )

        list_response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        row = next(item for item in list_response.data["data"]["results"] if item["id"] == job.pk)
        self.assertEqual(row["job_refer_links"], ["https://linkedin.com/jobs/1"])

        detail_response = self.client.get(f"/jobs/job-descriptions/{job.pk}/")
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_response.data["data"]["job_refer_links"], ["https://linkedin.com/jobs/1"])


class JobArchiveApiTests(APITestCase):
    """Phase 1 job archive: persist on job_descriptions, list filters, restore."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="archive-jobs@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Archive",
            last_name="Client",
            email="archive-client@example.com",
            company_name="Archive Co",
        )
        self.active_job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Active Role",
        )
        self.archived_job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=2,
            industry_designation="Archived Role",
            is_archived=True,
        )

    def test_list_hides_archived_jobs_by_default(self):
        response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.active_job.pk, ids)
        self.assertNotIn(self.archived_job.pk, ids)

    def test_list_show_archived_includes_archived_jobs(self):
        response = self.client.get("/jobs/job-descriptions/?show_archived=true")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(self.active_job.pk, ids)
        self.assertIn(self.archived_job.pk, ids)

    def test_list_archived_only_returns_archived_jobs(self):
        response = self.client.get("/jobs/job-descriptions/?archived_only=true")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertNotIn(self.active_job.pk, ids)
        self.assertIn(self.archived_job.pk, ids)
        row = next(item for item in response.data["data"]["results"] if item["id"] == self.archived_job.pk)
        self.assertTrue(row["is_archived"])

    def test_archive_job_sets_metadata(self):
        response = self.client.post(f"/jobs/job-descriptions/{self.active_job.pk}/archive/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertTrue(data["is_archived"])
        self.assertIsNotNone(data["archived_at"])
        self.assertEqual(data["archived_by"]["id"], self.user.pk)
        self.active_job.refresh_from_db()
        self.assertTrue(self.active_job.is_archived)
        self.assertEqual(self.active_job.archived_by_id, self.user.pk)

    def test_restore_job_clears_metadata(self):
        response = self.client.post(f"/jobs/job-descriptions/{self.archived_job.pk}/restore/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.data["data"]
        self.assertFalse(data["is_archived"])
        self.assertIsNone(data["archived_at"])
        self.assertIsNone(data["archived_by"])
        self.archived_job.refresh_from_db()
        self.assertFalse(self.archived_job.is_archived)
        self.assertIsNone(self.archived_job.archived_by_id)

    def test_retrieve_archived_job_by_id(self):
        response = self.client.get(f"/jobs/job-descriptions/{self.archived_job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["data"]["is_archived"])

    def test_archive_does_not_delete_candidate_link(self):
        from apps.candidates.models import Candidate, CandidateJobCorelation

        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Linked Candidate",
            primary_email="linked-candidate@example.com",
        )
        link = CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.active_job,
            lead=self.lead,
        )
        response = self.client.post(f"/jobs/job-descriptions/{self.active_job.pk}/archive/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(CandidateJobCorelation.objects.filter(pk=link.pk, is_active=True).exists())
        self.active_job.refresh_from_db()
        self.assertTrue(self.active_job.is_active)


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-delete-test-media-"),
)
class JobDeleteApiTests(APITestCase):
    """DELETE /jobs/job-descriptions/{id}/ soft-deletes job; JD file preserved for restore."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="delete-jobs@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Delete",
            last_name="Client",
            email="delete-client@example.com",
            company_name="Delete Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Delete Me Role",
        )
        self.job.jd_description.save(
            "spec.pdf",
            ContentFile(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"),
            save=True,
        )
        self.jd_path = self.job.jd_description.name

    def test_delete_returns_success_envelope(self):
        response = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        self.assertIsNone(response.data["data"])

    def test_delete_soft_deletes_job_and_hides_from_list(self):
        response = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(JobDescription.objects.filter(pk=self.job.pk).exists())
        row = JobDescription.all_objects.get(pk=self.job.pk)
        self.assertFalse(row.is_active)

        list_response = self.client.get("/jobs/job-descriptions/")
        ids = {item["id"] for item in list_response.data["data"]["results"]}
        self.assertNotIn(self.job.pk, ids)

    def test_delete_preserves_jd_file_in_storage(self):
        storage = self.job.jd_description.storage
        self.assertTrue(storage.exists(self.jd_path))

        with mock.patch.object(storage, "delete") as delete:
            response = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(storage.exists(self.jd_path))
        delete.assert_not_called()

        row = JobDescription.all_objects.get(pk=self.job.pk)
        self.assertFalse(row.is_active)
        self.assertEqual(row.jd_description.name, self.jd_path)

    def test_delete_soft_deletes_related_rows_without_deleting_candidate(self):
        from apps.candidates.models import Candidate, CandidateJobCorelation
        from apps.interviews.models import InterviewQnA
        from apps.notes.models import Note

        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Delete Test Candidate",
            primary_email="delete-candidate@example.com",
        )
        other_candidate = Candidate.objects.create(
            user=self.user,
            full_name="Other Candidate",
            primary_email="other-candidate@example.com",
        )
        link = CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.job,
            lead=self.lead,
        )
        other_job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=2,
            industry_designation="Other Role",
        )
        other_link = CandidateJobCorelation.objects.create(
            candidate=other_candidate,
            job_description=other_job,
            lead=self.lead,
        )
        note = Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Job note",
        )
        interview = InterviewQnA.objects.create(
            candidate=candidate,
            job=self.job,
            lead=self.lead,
        )

        response = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertTrue(Candidate.objects.filter(pk=candidate.pk, is_active=True).exists())
        self.assertTrue(Candidate.objects.filter(pk=other_candidate.pk, is_active=True).exists())
        self.assertFalse(CandidateJobCorelation.objects.filter(pk=link.pk).exists())
        self.assertTrue(CandidateJobCorelation.objects.filter(pk=other_link.pk, is_active=True).exists())
        self.assertFalse(Note.objects.filter(pk=note.pk).exists())
        self.assertFalse(InterviewQnA.objects.filter(pk=interview.pk).exists())

    def test_delete_requires_authentication(self):
        self.client.force_authenticate(user=None)
        response = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_delete_own_job_with_unauthorized_company_header(self):
        foreign_company = Company.objects.create(name="Foreign Delete Co", created_by=self.user)
        response = self.client.delete(
            f"/jobs/job-descriptions/{self.job.pk}/",
            HTTP_X_COMPANY_ID=str(foreign_company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(JobDescription.objects.filter(pk=self.job.pk).exists())

    def test_delete_already_deleted_job_returns_not_found(self):
        first = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertTrue(first.data["success"])
        self.assertIsNone(first.data["data"])

        second = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(second.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(
            second.data["error"]["message"],
            "No JobDescription matches the given query.",
        )


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-restore-test-media-"),
)
class JobRestoreDeletedApiTests(APITestCase):
    """POST /jobs/job-descriptions/{id}/restore-deleted/ restores soft-deleted jobs."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="restore-jobs@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Restore",
            last_name="Client",
            email="restore-client@example.com",
            company_name="Restore Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Restore Me Role",
        )
        self.job.jd_description.save(
            "spec.pdf",
            ContentFile(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"),
            save=True,
        )
        self.jd_path = self.job.jd_description.name

    def test_restore_deleted_job_returns_to_list(self):
        from apps.candidates.models import Candidate, CandidateJobCorelation
        from apps.interviews.models import InterviewQnA
        from apps.notes.models import Note

        candidate = Candidate.objects.create(
            user=self.user,
            full_name="Restore Candidate",
            primary_email="restore-candidate@example.com",
        )
        link = CandidateJobCorelation.objects.create(
            candidate=candidate,
            job_description=self.job,
            lead=self.lead,
        )
        note = Note.objects.create(
            user=self.user,
            job_description=self.job,
            note="Restore note",
        )
        interview = InterviewQnA.objects.create(
            candidate=candidate,
            job=self.job,
            lead=self.lead,
        )

        del_resp = self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        self.assertEqual(del_resp.status_code, status.HTTP_200_OK)

        storage = self.job.jd_description.storage
        self.assertTrue(storage.exists(self.jd_path))

        restore_resp = self.client.post(f"/jobs/job-descriptions/{self.job.pk}/restore-deleted/")
        self.assertEqual(restore_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(restore_resp.data["success"])

        self.assertTrue(JobDescription.objects.filter(pk=self.job.pk).exists())
        self.assertTrue(CandidateJobCorelation.objects.filter(pk=link.pk, is_active=True).exists())
        self.assertTrue(Note.objects.filter(pk=note.pk, is_active=True).exists())
        self.assertTrue(InterviewQnA.objects.filter(pk=interview.pk, is_active=True).exists())

        list_resp = self.client.get("/jobs/job-descriptions/")
        ids = {item["id"] for item in list_resp.data["data"]["results"]}
        self.assertIn(self.job.pk, ids)

    def test_deleted_only_list_shows_soft_deleted_jobs(self):
        self.client.delete(f"/jobs/job-descriptions/{self.job.pk}/")
        list_resp = self.client.get("/jobs/job-descriptions/?deleted_only=true")
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        ids = {item["id"] for item in list_resp.data["data"]["results"]}
        self.assertIn(self.job.pk, ids)


@override_settings(
    USE_S3=False,
    DEFAULT_FILE_STORAGE="django.core.files.storage.FileSystemStorage",
    MEDIA_ROOT=tempfile.mkdtemp(prefix="job-purge-test-media-"),
    JOB_SOFT_DELETE_RETENTION_POLICY=JobSoftDeleteRetentionPolicy.DAYS_30.value,
)
class JobRetentionPurgeTests(APITestCase):
    """Retention purge is disabled; expired soft-deleted jobs and JD files remain."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="purge-jobs@example.com",
            password="testpass123",
        )
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Purge",
            last_name="Client",
            email="purge-client@example.com",
            company_name="Purge Co",
        )
        self.job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Purge Role",
        )
        self.job.jd_description.save(
            "purge.pdf",
            ContentFile(b"%PDF-1.4\n"),
            save=True,
        )
        self.jd_path = self.job.jd_description.name

    def test_purge_expired_soft_deleted_job_retains_storage(self):
        from apps.jobs.services.job_service import delete_job, purge_expired_soft_deleted_jobs

        delete_job(instance=self.job, user=self.user)
        JobDescription.all_objects.filter(pk=self.job.pk).update(
            deleted_at=timezone.now() - timedelta(days=31),
        )

        storage = self.job.jd_description.storage
        self.assertTrue(storage.exists(self.jd_path))

        with mock.patch.object(storage, "delete") as delete:
            with self.captureOnCommitCallbacks(execute=True):
                purged = purge_expired_soft_deleted_jobs()
        self.assertEqual(purged, 0)
        self.assertTrue(JobDescription.all_objects.filter(pk=self.job.pk).exists())
        self.assertTrue(storage.exists(self.jd_path))
        delete.assert_not_called()

    def test_hard_delete_job_is_suppressed(self):
        from apps.jobs.services.job_lifecycle_service import hard_delete_job

        hard_delete_job(instance=self.job)

        self.assertTrue(JobDescription.all_objects.filter(pk=self.job.pk).exists())


class JobOwnerApiTests(APITestCase):
    """Job owner assignment, defaults, validation, and API serialization."""

    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(
            email="job-owner-primary@example.com",
            password="testpass123",
            first_name="Primary",
            last_name="Recruiter",
        )
        self.other_member = User.objects.create_user(
            email="job-owner-member@example.com",
            password="testpass123",
            first_name="Team",
            last_name="Member",
        )
        self.outsider = User.objects.create_user(
            email="job-owner-outsider@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Client",
            last_name="Contact",
            email="client@example.com",
            company_name="Owner Test Co",
        )
        self.company = Company.objects.create(name="Owner Test Co", created_by=self.user)
        self.role = Role.objects.create(name="Recruiter", is_editable=False)
        CompanyMember.objects.create(
            company=self.company,
            user=self.user,
            role=self.role,
            is_active=True,
        )
        CompanyMember.objects.create(
            company=self.company,
            user=self.other_member,
            role=self.role,
            is_active=True,
        )

    def test_create_requires_explicit_owner_id(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {"lead": self.lead.pk, "client_job_designation": "Missing Owner Role"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        fields = response.data["error"]["fields"]
        self.assertIn("owner_id", fields)
        self.assertFalse(JobDescription.objects.filter(client_job_designation="Missing Owner Role").exists())

    def test_create_rejects_null_owner_id(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Null Owner Role",
                "owner_id": None,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        fields = response.data["error"]["fields"]
        self.assertIn("owner_id", fields)

    def test_create_with_explicit_owner_id(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Default Owner Role",
                "owner_id": self.user.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["owner"]["id"], self.user.pk)
        job = JobDescription.objects.get(pk=data["id"])
        self.assertEqual(job.owner_id, self.user.pk)

    def test_create_with_explicit_owner_in_company_context(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Assigned Owner Role",
                "owner_id": self.other_member.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.data["data"]
        self.assertEqual(data["owner"]["id"], self.other_member.pk)
        self.assertEqual(data["owner"]["email"], self.other_member.email)

    def test_create_rejects_non_member_owner_in_company_context(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Invalid Owner Role",
                "owner_id": self.outsider.pk,
            },
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        fields = response.data["error"]["fields"]
        self.assertIn("owner_id", fields)

    def test_solo_user_cannot_assign_another_user_as_owner(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Solo Invalid Owner",
                "owner_id": self.outsider.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        fields = response.data["error"]["fields"]
        self.assertIn("owner_id", fields)

    def test_assign_company_member_without_company_header(self):
        """Members API resolves company from membership; owner need not send X-Company-Id."""
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Teammate Owner",
                "owner_id": self.other_member.pk,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["data"]["owner"]["id"], self.other_member.pk)

    def test_company_members_without_header_returns_all_members(self):
        response = self.client.get("/companies/members/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user_ids = {row["user"]["id"] for row in response.data["data"]}
        self.assertEqual(user_ids, {self.user.pk, self.other_member.pk})

    def test_list_and_detail_include_owner(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=77,
            client_job_designation="Owned Role",
            owner=self.other_member,
        )
        list_response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        row = next(item for item in list_response.data["data"]["results"] if item["id"] == job.pk)
        self.assertEqual(row["owner"]["id"], self.other_member.pk)
        self.assertEqual(row["owner"]["first_name"], "Team")

        detail_response = self.client.get(f"/jobs/job-descriptions/{job.pk}/")
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertEqual(detail_response.data["data"]["owner"]["id"], self.other_member.pk)

    def test_list_and_detail_return_null_owner_for_unassigned_job(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=81,
            client_job_designation="Unassigned Role",
            owner=None,
        )
        list_response = self.client.get("/jobs/job-descriptions/")
        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        row = next(item for item in list_response.data["data"]["results"] if item["id"] == job.pk)
        self.assertIsNone(row["owner"])

        detail_response = self.client.get(f"/jobs/job-descriptions/{job.pk}/")
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)
        self.assertIsNone(detail_response.data["data"]["owner"])

    def test_list_filter_by_owner_id(self):
        owned_by_other = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=78,
            industry_designation="Other Owner Job",
            owner=self.other_member,
        )
        owned_by_self = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=79,
            industry_designation="Self Owner Job",
            owner=self.user,
        )
        response = self.client.get(
            f"/jobs/job-descriptions/?owner_id={self.other_member.pk}",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in response.data["data"]["results"]}
        self.assertIn(owned_by_other.pk, ids)
        self.assertNotIn(owned_by_self.pk, ids)

    def test_update_owner(self):
        job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=80,
            industry_designation="Reassign Owner Job",
            owner=self.user,
        )
        response = self.client.patch(
            f"/jobs/job-descriptions/{job.pk}/",
            {"owner_id": self.other_member.pk},
            format="json",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["data"]["owner"]["id"], self.other_member.pk)
        job.refresh_from_db()
        self.assertEqual(job.owner_id, self.other_member.pk)

    def test_company_members_endpoint_returns_active_members(self):
        response = self.client.get(
            "/companies/members/",
            HTTP_X_COMPANY_ID=str(self.company.pk),
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user_ids = {row["user"]["id"] for row in response.data["data"]}
        self.assertEqual(user_ids, {self.user.pk, self.other_member.pk})


class FilterOptionsUnitTests(TestCase):
    """Shared filter option deduplication helpers."""

    def test_dedupe_merges_case_variants(self):
        result = dedupe_filter_options(["bangalore", "Bangalore", "BANGALORE"])
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0].casefold(), "bangalore")

    def test_dedupe_keeps_distinct_locations(self):
        result = dedupe_filter_options(["Bengaluru", "Bangalore, India", "Bangalore"])
        self.assertEqual(result, ["Bangalore", "Bangalore, India", "Bengaluru"])

    def test_dedupe_picks_most_frequent_variant(self):
        result = dedupe_filter_options(["bangalore", "bangalore", "Bangalore"])
        self.assertEqual(result, ["bangalore"])


class JobLocationFilterOptionsApiTests(APITestCase):
    """GET /jobs/job-descriptions/location-options/ returns deduplicated locations."""

    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="job-locations@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.user)
        self.lead = Lead.objects.create(
            owner=self.user,
            first_name="Location",
            last_name="Client",
            email="location-client@example.com",
            company_name="Location Co",
        )
        self.job_bangalore_lower = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=1,
            industry_designation="Role A",
            job_location="bangalore",
        )
        self.job_bangalore_title = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=2,
            industry_designation="Role B",
            job_location="Bangalore",
        )
        self.job_bengaluru = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=3,
            industry_designation="Role C",
            job_location="Bengaluru",
        )
        self.job_delhi = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=4,
            industry_designation="Role D",
            job_location="Delhi",
        )

    def test_location_options_returns_deduplicated_scoped_locations(self):
        response = self.client.get("/jobs/job-descriptions/location-options/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        locations = response.data["data"]["locations"]
        self.assertEqual(locations, ["Bangalore", "Bengaluru", "Delhi"])

    def test_location_options_ignores_job_location_query_param(self):
        """Dropdown options must stay full even if job_location is passed (Issue 2 regression)."""
        response = self.client.get("/jobs/job-descriptions/location-options/?job_location=Delhi")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        locations = response.data["data"]["locations"]
        self.assertEqual(locations, ["Bangalore", "Bengaluru", "Delhi"])

    def test_location_options_excludes_other_users_jobs(self):
        other_user = get_user_model().objects.create_user(
            email="job-locations-other@example.com",
            password="testpass123",
        )
        other_lead = Lead.objects.create(
            owner=other_user,
            first_name="Other",
            last_name="Client",
            email="other-client@example.com",
            company_name="Other Co",
        )
        JobDescription.objects.create(
            lead=other_lead,
            client_job_id=99,
            industry_designation="Foreign Role",
            job_location="Mumbai",
        )
        response = self.client.get("/jobs/job-descriptions/location-options/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("Mumbai", response.data["data"]["locations"])

    def test_location_options_honors_status_filter(self):
        closed_job = JobDescription.objects.create(
            lead=self.lead,
            client_job_id=5,
            industry_designation="Closed Role",
            job_location="Chennai",
            status="closed",
        )
        response = self.client.get("/jobs/job-descriptions/location-options/?status=closed")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["data"]["locations"], ["Chennai"])
        closed_job.delete()

