from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase
from unittest import mock

from apps.jobs.models import JobDescription
from apps.leads.models import Lead
from apps.companies.models import Company, CompanyMember, Role


class JobDescriptionJdFileApiTests(APITestCase):
    """GET .../jd-file/ streams the JD with inline Content-Disposition (preview pipeline)."""

    def setUp(self):
        user = get_user_model().objects.create_user(
            email="jdfile@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)
        lead = Lead.objects.create(
            owner=user,
            first_name="Acme",
            last_name="Recruiting",
            email="acme.jdfile@example.com",
            company_name="Acme Corp",
        )
        self.job = JobDescription.objects.create(
            lead=lead,
            industry_designation="PDF Preview Role",
        )
        self.job.jd_description.save(
            "spec.pdf",
            ContentFile(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"),
            save=True,
        )

    def test_jd_file_streams_inline_pdf(self):
        url = f"/jobs/job-descriptions/{self.job.pk}/jd-file/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Content-Type"].split(";")[0], "application/pdf")
        cd = response.get("Content-Disposition", "")
        self.assertIn("inline", cd.lower())
        body = b"".join(response.streaming_content)
        self.assertIn(b"%PDF", body[:8])

    def test_jd_file_404_when_no_upload(self):
        empty = JobDescription.objects.create(
            lead=self.job.lead,
            industry_designation="No JD",
        )
        url = f"/jobs/job-descriptions/{empty.pk}/jd-file/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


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
        from io import BytesIO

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

    def test_create_without_client_job_id_assigns_sequential_ids_per_client_company(self):
        r1 = self.client.post("/jobs/job-descriptions/", {"lead": self.lead_a.pk}, format="json")
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertTrue(r1.data["success"])
        self.assertEqual(r1.data["data"]["client_job_id"], 1)

        r2 = self.client.post("/jobs/job-descriptions/", {"lead": self.lead_b.pk}, format="json")
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.data["data"]["client_job_id"], 2)

    def test_manual_client_job_id_supported_and_auto_fills_after_high_manual_id(self):
        r_manual = self.client.post(
            "/jobs/job-descriptions/",
            {"lead": self.lead_a.pk, "client_job_id": 900},
            format="json",
        )
        self.assertEqual(r_manual.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r_manual.data["data"]["client_job_id"], 900)

        r_auto = self.client.post("/jobs/job-descriptions/", {"lead": self.lead_b.pk}, format="json")
        self.assertEqual(r_auto.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r_auto.data["data"]["client_job_id"], 901)

    def test_duplicate_client_job_id_same_company_rejected_across_leads(self):
        JobDescription.objects.create(
            lead=self.lead_a,
            client_job_id=4242,
            industry_designation="Existing",
        )
        r = self.client.post(
            "/jobs/job-descriptions/",
            {"lead": self.lead_b.pk, "client_job_id": 4242},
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
            {"lead": self.lead_a.pk, "client_job_id": 55},
            format="json",
        )
        r = self.client.post(
            "/jobs/job-descriptions/",
            {"lead": other.pk, "client_job_id": 55},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r.data["data"]["client_job_id"], 55)

    def test_unscoped_lead_allocates_per_lead_only(self):
        r1 = self.client.post("/jobs/job-descriptions/", {"lead": self.lead_solo.pk}, format="json")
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
        r2 = self.client.post("/jobs/job-descriptions/", {"lead": lead_solo_2.pk}, format="json")
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.data["data"]["client_job_id"], 1)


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

    def test_create_accepts_structured_jd_arrays(self):
        response = self.client.post(
            "/jobs/job-descriptions/",
            {
                "lead": self.lead.pk,
                "client_job_designation": "Backend Engineer",
                "mandatory_skills": ["Python", "Django"],
                "optional_skills": ["AWS"],
                "key_responsibilities": ["Build APIs", "Improve observability"],
            },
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
            {"lead": self.lead.pk, "client_job_designation": "Empty Arrays Role"},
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

