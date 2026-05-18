from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APITestCase

from apps.jobs.models import JobDescription
from apps.leads.models import Lead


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
