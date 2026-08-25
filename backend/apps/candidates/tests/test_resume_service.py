from io import BytesIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from docx import Document

from apps.candidates.models import Candidate
from apps.candidates.services import resume_parser, resume_pipeline, resume_service
from apps.candidates.services.resume_service import parse_resume_upload
from core.ai import get_last_error, parse_resume_with_llm


def build_docx_upload(
    name: str = "resume.docx",
    *,
    paragraphs: list[str] | None = None,
) -> SimpleUploadedFile:
    document = Document()
    for paragraph in paragraphs or []:
        document.add_paragraph(paragraph)

    output = BytesIO()
    document.save(output)
    output.seek(0)
    return SimpleUploadedFile(
        name,
        output.read(),
        content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


def build_txt_upload(text: str, name: str = "resume.txt") -> SimpleUploadedFile:
    return SimpleUploadedFile(name, text.encode("utf-8"), content_type="text/plain")


class ResumeParserNameExtractionTests(SimpleTestCase):
    def test_extract_colonel_sanjay_gupta(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Colonel Sanjay Gupta",
                "sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
            ])
        )
        self.assertEqual(fields["full_name"], "Colonel Sanjay Gupta")

    def test_extract_col_sanjay_gupta_retd(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Col. Sanjay Gupta (Retd)",
                "sanjaygupta.20646@gmail.com",
            ])
        )
        self.assertEqual(fields["full_name"], "Col. Sanjay Gupta")

    def test_extract_brigadier_r_k_sharma(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Brigadier R K Sharma",
                "rk.sharma@example.com",
            ])
        )
        self.assertEqual(fields["full_name"], "Brigadier R K Sharma")

    def test_extract_dr_amit_kumar_phd(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Dr Amit Kumar PhD",
                "amit.kumar@example.com",
            ])
        )
        self.assertEqual(fields["full_name"], "Dr Amit Kumar PhD")

    def test_extract_name_with_phone_on_same_line(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Colonel Sanjay Gupta +91 98745 31293",
                "sanjaygupta.20646@gmail.com",
            ])
        )
        self.assertEqual(fields["full_name"], "Colonel Sanjay Gupta")
        self.assertEqual(fields["phone"], "+919874531293")

    def test_extract_name_with_email_on_same_line(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "Colonel Sanjay Gupta sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
            ])
        )
        self.assertEqual(fields["full_name"], "Colonel Sanjay Gupta")
        self.assertEqual(fields["primary_email"], "sanjaygupta.20646@gmail.com")

    def test_extract_name_from_ocr_merged_header_line(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "\n".join([
                "COLONEL SANJAY GUPTA | Defence Consultant | sanjaygupta.20646@gmail.com | +91 98745 31293",
                "Professional Summary",
            ])
        )
        self.assertEqual(fields["full_name"], "COLONEL SANJAY GUPTA")

    def test_objective_line_is_not_extracted_as_name(self):
        fields = resume_parser.parse_candidate_fields_from_text(
            "Experienced professional seeking new opportunities."
        )
        self.assertNotIn("full_name", fields)


class ResumeServiceTests(APITestCase):
    def test_parse_resume_extracts_company_when_title_line_between_company_and_dates(self):
        text = "\n".join([
            "SHORVEER SINGH",
            "Senior Data Engineer",
            "shoor_negi@hotmail.com",
            "WORK EXPERIENCE",
            "APPLE",
            "DATA ARCHITECT | DATA LEAD",
            "Jan 2020 - Present (5 years 11 months)",
            "Built Apple's Global Leadership Dashboard",
            "TO THE NEW",
            "Jan 2018 - Jan 2020",
        ])
        fields = resume_parser.parse_candidate_fields_from_text(text)

        self.assertEqual(fields["current_company"], "APPLE")

    def test_extract_full_name_allows_skillset_without_false_banned_match(self):
        parser = resume_parser.ResumeAutofillParser()
        lines = ["Jane Skillset Doe", "jane@example.com"]

        self.assertEqual(parser._extract_full_name(lines), "Jane Skillset Doe")

    def test_extract_full_name_still_skips_section_header_tokens(self):
        parser = resume_parser.ResumeAutofillParser()
        lines = ["Professional Summary", "Jane Doe"]

        self.assertEqual(parser._extract_full_name(lines), "Jane Doe")

    def test_is_experience_section_stop_handles_decorated_headings(self):
        parser = resume_parser.ResumeAutofillParser()

        self.assertTrue(parser._is_experience_section_stop("Education & Certifications"))
        self.assertTrue(parser._is_experience_section_stop("Skills (Technical)"))
        self.assertTrue(parser._is_experience_section_stop("• Education"))
        self.assertFalse(parser._is_experience_section_stop("Education First"))

    def test_parse_resume_extracts_company_from_work_experience_section(self):
        text = "\n".join([
            "SHORVEER SINGH",
            "Senior Data Engineer",
            "shoor_negi@hotmail.com",
            "CONTACT",
            "9599479146",
            "WORK EXPERIENCE",
            "APPLE",
            "Jan 2020 - Present (5 years 11 months)",
            "DATA ARCHITECT | DATA LEAD",
        ])
        fields = resume_parser.parse_candidate_fields_from_text(text)

        self.assertEqual(fields["full_name"], "SHORVEER SINGH")
        self.assertEqual(fields["primary_email"], "shoor_negi@hotmail.com")
        self.assertEqual(fields["phone"], "+919599479146")
        self.assertEqual(fields["current_title"], "Senior Data Engineer")
        self.assertEqual(fields["current_company"], "APPLE")

    def test_parse_resume_upload_extracts_candidate_fields(self):
        uploaded = build_docx_upload(
            paragraphs=[
                "Jane Doe",
                "Senior Python Developer at Example Labs",
                "jane@example.com",
                "+91 98765 43210",
                "LinkedIn: linkedin.com/in/janedoe",
                "GitHub: github.com/janedoe",
                "Experience: 6 years",
                "Skills: Python, Django, React, PostgreSQL",
            ]
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}) as llm_mock:
            result = parse_resume_upload(uploaded)

        self.assertEqual(result["warnings"], [])
        self.assertEqual(result["fields"]["full_name"], "Jane Doe")
        self.assertEqual(result["fields"]["primary_email"], "jane@example.com")
        self.assertEqual(result["fields"]["phone"], "+919876543210")
        self.assertEqual(result["fields"]["current_title"], "Senior Python Developer")
        self.assertEqual(result["fields"]["current_company"], "Example Labs")
        self.assertEqual(result["fields"]["linkedin_url"], "https://linkedin.com/in/janedoe")
        self.assertEqual(result["fields"]["github_url"], "https://github.com/janedoe")
        self.assertEqual(result["fields"]["years_of_experience"], 6.0)
        self.assertIn("Python", result["fields"]["skills"])
        self.assertIn("confidence", result)
        self.assertGreaterEqual(result["confidence"], 0.5)
        self.assertEqual(result["source"]["rules"], True)
        self.assertEqual(result["source"]["ai"], False)
        self.assertEqual(result["source"]["cv_verified"], False)
        self.assertIn("diagnostics", result)
        llm_mock.assert_not_called()

    def test_parse_resume_endpoint_returns_autofill_fields(self):
        user = get_user_model().objects.create_user(email="parser@example.com", password="testpass123")
        self.client.force_authenticate(user=user)

        uploaded = build_docx_upload(
            paragraphs=[
                "John Smith",
                "Backend Engineer",
                "john@example.com",
                "Skills: Python, Django",
            ]
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            response = self.client.post(
                "/candidates/candidates/parse-resume/",
                {"resume": uploaded},
                format="multipart",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        data = response.data["data"]
        self.assertEqual(data["fields"]["full_name"], "John Smith")
        self.assertEqual(data["fields"]["primary_email"], "john@example.com")
        self.assertIn("confidence", data)
        self.assertIn("source", data)

    def test_parse_resume_endpoint_accepts_txt_upload(self):
        user = get_user_model().objects.create_user(email="txt@example.com", password="testpass123")
        self.client.force_authenticate(user=user)

        uploaded = build_txt_upload(
            "\n".join([
                "Alice Johnson",
                "alice.j@example.com",
                "Data Engineer at Globex",
                "Skills: Python, SQL, Airflow",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            response = self.client.post(
                "/candidates/candidates/parse-resume/",
                {"resume": uploaded},
                format="multipart",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        self.assertEqual(response.data["data"]["fields"]["primary_email"], "alice.j@example.com")

    @override_settings(MAX_RESUME_FILE_SIZE_MB=1)
    def test_parse_resume_endpoint_rejects_oversize_file(self):
        from core.upload_limits import resume_file_too_large_message

        user = get_user_model().objects.create_user(email="parser-big@example.com", password="testpass123")
        self.client.force_authenticate(user=user)

        uploaded = SimpleUploadedFile("big.pdf", b"x" * (1024 * 1024 + 1), content_type="application/pdf")
        response = self.client.post(
            "/candidates/candidates/parse-resume/",
            {"resume": uploaded},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data["error"]["fields"]["resume"],
            resume_file_too_large_message(),
        )

    def test_parse_resume_endpoint_rejects_unsupported_file_types(self):
        user = get_user_model().objects.create_user(email="parser-invalid@example.com", password="testpass123")
        self.client.force_authenticate(user=user)

        uploaded = SimpleUploadedFile("resume.jpg", b"\xff\xd8\xff\xe0not-a-real-jpeg", content_type="image/jpeg")
        response = self.client.post(
            "/candidates/candidates/parse-resume/",
            {"resume": uploaded},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data["error"]["fields"]["resume"],
            resume_service.UNSUPPORTED_EXTENSION_MESSAGE,
        )

    def test_parse_resume_prefers_person_name_over_job_title(self):
        uploaded = build_docx_upload(
            paragraphs=[
                "DATA ANALYST",
                "PIYUSH SHAHI",
                "piyushshahi1997@gmail.com",
                "+91 8986176923",
            ]
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = parse_resume_upload(uploaded)

        self.assertEqual(result["fields"]["full_name"], "PIYUSH SHAHI")
        self.assertEqual(result["fields"]["current_title"], "DATA ANALYST")

    def test_extract_full_name_skips_pipe_separated_headline(self):
        parser = resume_parser.ResumeAutofillParser()
        lines = [
            "Delivery Leader | Murex SRE | Data Platform Modernization",
            "DHANANJAYAN PROFESSIONAL SUMMARY",
            "Visionary Murex & Data Engineering Leader with 19+ years in IT.",
            "MANIRAJ IT, specializing in MX platform integrations offshore.",
            "buzzdeej@gmail.com",
        ]

        self.assertEqual(parser._extract_full_name(lines), "DHANANJAYAN MANIRAJ")

    def test_extract_full_name_reconstructs_split_pdf_header_name(self):
        parser = resume_parser.ResumeAutofillParser()
        lines = [
            "Senior Data Engineer | Python | AWS",
            "JOHN PROFESSIONAL SUMMARY",
            "Experienced engineer building data platforms.",
            "SMITH LLC, delivering analytics solutions.",
        ]

        self.assertEqual(parser._extract_full_name(lines), "JOHN SMITH")

    def test_rule_parser_does_not_infer_years_from_timeline_only(self):
        uploaded = build_txt_upload(
            "\n".join([
                "Jane Doe",
                "jane@example.com",
                "Experience",
                "Software Engineer | Acme",
                "Jan 2018 - Mar 2020",
                "Senior Engineer | Globex",
                "Apr 2020 - Mar 2022",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = parse_resume_upload(uploaded)

        self.assertNotIn("years_of_experience", result["fields"])

    def test_rule_parser_does_not_count_overlapping_timeline_ranges(self):
        uploaded = build_txt_upload(
            "\n".join([
                "John Smith",
                "john@example.com",
                "Work Experience",
                "Consultant",
                "Jan 2019 - Dec 2020",
                "Program Lead",
                "Jun 2020 - Present",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = parse_resume_upload(uploaded)

        self.assertNotIn("years_of_experience", result["fields"])

    def test_rule_parser_rejects_section_header_as_name(self):
        # Regression for real-world bug: rule parser used to extract
        # "PROFESSIONAL SNAPSHOT" as the candidate's full name.
        uploaded = build_docx_upload(
            paragraphs=[
                "PROFESSIONAL SNAPSHOT",
                "Sanjay Gupta",
                "sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
            ]
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = parse_resume_upload(uploaded)

        self.assertEqual(result["fields"]["full_name"], "Sanjay Gupta")

    def test_bulk_parse_resume_two_files_success(self):
        user = get_user_model().objects.create_user(email="bulk-ok@example.com", password="testpass123")
        self.client.force_authenticate(user=user)
        a = build_txt_upload("Bob\nbob@example.com\n", name="a.txt")
        b = build_txt_upload("Carol\nc@example.com\n", name="b.txt")

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            response = self.client.post(
                "/candidates/candidates/bulk-parse-resume/",
                {"resumes": [a, b]},
                format="multipart",
            )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["success"])
        data = response.data["data"]
        self.assertIn("results", data)
        self.assertEqual(len(data["results"]), 2)
        self.assertTrue(data["results"][0]["ok"])
        self.assertTrue(data["results"][1]["ok"])
        self.assertEqual(data["results"][0]["file_name"], "a.txt")
        self.assertEqual(data["results"][0]["fields"]["primary_email"], "bob@example.com")
        self.assertEqual(data["results"][1]["fields"]["primary_email"], "c@example.com")
        self.assertIn("confidence", data["results"][0])

    def test_bulk_parse_resume_rejects_empty(self):
        user = get_user_model().objects.create_user(email="bulk-empty@example.com", password="testpass123")
        self.client.force_authenticate(user=user)
        response = self.client.post(
            "/candidates/candidates/bulk-parse-resume/",
            {},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(response.data["success"])
        self.assertIn("resumes", response.data["error"]["fields"])

    def test_bulk_parse_resume_rejects_too_many_files(self):
        user = get_user_model().objects.create_user(email="bulk-max@example.com", password="testpass123")
        self.client.force_authenticate(user=user)
        f1 = build_txt_upload("x1\na@a.com", name="1.txt")
        f2 = build_txt_upload("x2\nb@b.com", name="2.txt")
        f3 = build_txt_upload("x3\nc@c.com", name="3.txt")
        with override_settings(RESUME_BULK_MAX_FILES=2):
            response = self.client.post(
                "/candidates/candidates/bulk-parse-resume/",
                {"resumes": [f1, f2, f3]},
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("resumes", response.data["error"]["fields"])

    def test_bulk_parse_resume_rejects_unsupported_file_type_in_batch(self):
        user = get_user_model().objects.create_user(email="bulk-badext@example.com", password="testpass123")
        self.client.force_authenticate(user=user)
        good = build_txt_upload("A\na@a.com", name="a.txt")
        bad = SimpleUploadedFile("x.jpg", b"\xff", content_type="image/jpeg")
        response = self.client.post(
            "/candidates/candidates/bulk-parse-resume/",
            {"resumes": [good, bad]},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("resumes", response.data["error"]["fields"])

    def test_bulk_parse_resume_per_file_error_does_not_fail_whole_request(self):
        user = get_user_model().objects.create_user(email="bulk-mixed@example.com", password="testpass123")
        self.client.force_authenticate(user=user)
        a = build_txt_upload("A\na@a.com", name="a.txt")
        b = build_txt_upload("B\nb@b.com", name="b.txt")
        ok_payload = {
            "fields": {"primary_email": "a@a.com", "full_name": "A"},
            "warnings": [],
            "confidence": 0.5,
            "source": {"rules": True, "ai": False, "cv_verified": False},
        }
        with mock.patch(
            "apps.candidates.services.resume_service.parse_resume_upload",
            side_effect=[ok_payload, resume_service.ResumeParseError("Simulated fail")],
        ):
            response = self.client.post(
                "/candidates/candidates/bulk-parse-resume/",
                {"resumes": [a, b]},
                format="multipart",
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        r = response.data["data"]["results"]
        self.assertTrue(r[0]["ok"])
        self.assertFalse(r[1]["ok"])
        self.assertEqual(r[1]["error"]["code"], "PARSE_ERROR")
        self.assertIn("Simulated fail", r[1]["error"]["message"])


class CandidateCreateApiTests(APITestCase):
    def test_create_candidate_response_includes_saved_id(self):
        user = get_user_model().objects.create_user(
            email="creator@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)

        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Created Candidate",
                "primary_email": "created@example.com",
                "source": "manual",
                "status": "new",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data["success"])
        self.assertTrue(response.data["data"]["id"])
        self.assertEqual(response.data["data"]["full_name"], "Created Candidate")

    def test_create_multipart_resume_single_request(self):
        """Frontend create with resume uses one multipart POST (profile + file together)."""
        user = get_user_model().objects.create_user(
            email="single@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)

        uploaded = SimpleUploadedFile(
            "attachment.pdf",
            b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF",
            content_type="application/pdf",
        )
        response = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Single Request Resume",
                "primary_email": "single.resume@example.com",
                "source": "manual",
                "status": "new",
                "resume": uploaded,
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data["success"])
        cid = response.data["data"]["id"]
        candidate = Candidate.objects.get(pk=cid)
        self.assertTrue(candidate.resume)
        self.assertIn("attachment", candidate.resume.name)

    def test_create_then_patch_resume_attaches_file(self):
        """Legacy two-step save (JSON POST + multipart PATCH) remains supported."""
        user = get_user_model().objects.create_user(
            email="attach@example.com",
            password="testpass123",
        )
        self.client.force_authenticate(user=user)

        create = self.client.post(
            "/candidates/candidates/",
            {
                "full_name": "Resume Attach Test",
                "primary_email": "resume.attach@example.com",
                "source": "manual",
                "status": "new",
            },
            format="json",
        )
        self.assertEqual(create.status_code, status.HTTP_201_CREATED)
        self.assertTrue(create.data["success"])
        cid = create.data["data"]["id"]

        uploaded = SimpleUploadedFile(
            "attachment.pdf",
            b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF",
            content_type="application/pdf",
        )
        patch = self.client.patch(
            f"/candidates/candidates/{cid}/",
            {"resume": uploaded},
            format="multipart",
        )
        self.assertEqual(patch.status_code, status.HTTP_200_OK)
        self.assertTrue(patch.data["success"])

        candidate = Candidate.objects.get(pk=cid)
        self.assertTrue(candidate.resume)
        self.assertIn("attachment", candidate.resume.name)


def _strong_confidence_fields(**overrides: object) -> dict:
    fields = {
        "full_name": "Jane Doe",
        "primary_email": "jane@example.com",
        "phone": "+91 9876543210",
        "current_title": "Senior Developer",
        "current_company": "Acme Corp",
        "skills": ["Python", "Django", "PostgreSQL"],
        "years_of_experience": 8,
        "industry": "SaaS",
    }
    fields.update(overrides)
    return fields


class ResumeConfidenceQualityTests(SimpleTestCase):
    """Focused tests for quality-aware _confidence() scoring."""

    def test_confidence_strong_resume_high(self):
        score = resume_pipeline._confidence(_strong_confidence_fields())
        self.assertGreaterEqual(score, 0.85)

    def test_confidence_malformed_email_lowers_score(self):
        baseline = resume_pipeline._confidence(_strong_confidence_fields())
        malformed = resume_pipeline._confidence(
            _strong_confidence_fields(primary_email="not-an-email")
        )
        self.assertLess(malformed, baseline)

    def test_confidence_suspicious_placeholder_name(self):
        score = resume_pipeline._confidence({
            "full_name": "Professional Summary",
            "primary_email": "jane@example.com",
            "phone": "+91 9876543210",
            "current_title": "Developer",
        })
        self.assertLess(score, 0.5)

    def test_confidence_noisy_title_or_company(self):
        baseline = resume_pipeline._confidence(_strong_confidence_fields())
        noisy_title = resume_pipeline._confidence(
            _strong_confidence_fields(current_title="###@@@ Experience")
        )
        placeholder_company = resume_pipeline._confidence(
            _strong_confidence_fields(current_company="N/A")
        )
        self.assertLess(noisy_title, baseline)
        self.assertLess(placeholder_company, baseline)

    def test_confidence_weak_incomplete_resume(self):
        score = resume_pipeline._confidence({
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
        })
        self.assertLess(score, 0.35)

    def test_confidence_invalid_phone_partial_credit(self):
        baseline = resume_pipeline._confidence(_strong_confidence_fields())
        invalid_phone = resume_pipeline._confidence(
            _strong_confidence_fields(phone="123")
        )
        self.assertLess(invalid_phone, baseline)

    def test_confidence_consistency_title_equals_company(self):
        distinct = resume_pipeline._confidence(_strong_confidence_fields())
        same = resume_pipeline._confidence(
            _strong_confidence_fields(
                current_title="Acme Corp",
                current_company="Acme Corp",
            )
        )
        self.assertLess(same, distinct)


class ResumePipelineTests(APITestCase):
    """Focused tests for pipeline orchestration / merge / confidence."""

    def setUp(self):
        super().setUp()
        cache.clear()

    def tearDown(self):
        cache.clear()
        super().tearDown()

    def test_pipeline_skips_llm_when_rules_strong(self):
        uploaded = build_docx_upload(
            paragraphs=[
                "Jane Doe",
                "Senior Python Developer at Example Labs",
                "jane@example.com",
                "+91 98765 43210",
                "Skills: Python, Django",
            ]
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}) as llm_mock:
            result = resume_pipeline.run_resume_pipeline(uploaded)

        llm_mock.assert_not_called()
        self.assertFalse(result["source"]["ai"])
        self.assertEqual(result["fields"]["primary_email"], "jane@example.com")

    def test_pipeline_falls_back_to_llm_when_rules_weak(self):
        # A barely-parseable resume: no email, no recognizable name line.
        uploaded = build_txt_upload("Experienced professional seeking new opportunities.")

        llm_result = {
            "full_name": "Ravi Kumar",
            "primary_email": "ravi.k@example.com",
            "current_title": "Product Manager",
            "current_designation": "Senior Product Manager",
            "current_company": "Innotech",
            "industry": "B2B SaaS",
            "skills": ["Leadership", "Roadmapping"],
            "education_highlights": ["MBA, IIM Ahmedabad"],
            "key_achievements": ["Scaled product revenue by 3x"],
        }
        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value=llm_result) as llm_mock:
            result = resume_pipeline.run_resume_pipeline(uploaded)

        llm_mock.assert_called_once()
        self.assertTrue(result["source"]["ai"])
        self.assertTrue(result["source"]["cv_verified"])
        self.assertEqual(result["fields"]["primary_email"], "ravi.k@example.com")
        self.assertEqual(result["fields"]["full_name"], "Ravi Kumar")
        self.assertEqual(result["fields"]["current_title"], "Product Manager")
        self.assertEqual(result["fields"]["current_designation"], "Senior Product Manager")
        self.assertEqual(result["fields"]["industry"], "B2B SaaS")
        self.assertEqual(result["fields"]["education_highlights"], ["MBA, IIM Ahmedabad"])
        self.assertEqual(result["fields"]["key_achievements"], ["Scaled product revenue by 3x"])
        self.assertIn(resume_service.AI_FALLBACK_USED_MESSAGE, result["warnings"])

    def test_merge_rule_wins_for_structured_fields(self):
        rule_fields = {
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
            "phone": "+91 98765 43210",
        }
        ai_fields = {
            "full_name": "Jane D",  # should be ignored — rule was populated
            "primary_email": "jane_wrong@example.com",  # should be ignored
            "phone": "+91 00000 00000",  # should be ignored
            "current_company": "New Co",  # should fill gap
        }

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(merged["full_name"], "Jane Doe")
        self.assertEqual(merged["primary_email"], "jane@example.com")
        self.assertEqual(merged["phone"], "+91 98765 43210")
        self.assertEqual(merged["current_company"], "New Co")

    def test_merge_skills_are_union(self):
        rule_fields = {"skills": ["Python", "Django"]}
        ai_fields = {"skills": ["django", "Kubernetes", "Python"]}

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(merged["skills"], ["Python", "Django", "Kubernetes"])

    def test_confidence_reflects_populated_critical_fields(self):
        self.assertEqual(resume_pipeline._confidence({}), 0.0)
        score = resume_pipeline._confidence({
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
            "phone": "+91 9876543210",
            "current_title": "Developer",
            "current_company": "Acme",
            "skills": ["Python", "Django"],
        })
        self.assertGreaterEqual(score, 0.7)

    def test_confidence_includes_years_and_industry(self):
        base_fields = {
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
            "phone": "+91 9876543210",
            "current_title": "Developer",
            "current_company": "Acme",
            "skills": ["Python", "Django"],
        }

        self.assertGreaterEqual(resume_pipeline._confidence(base_fields), 0.7)
        self.assertGreaterEqual(
            resume_pipeline._confidence({
                **base_fields,
                "years_of_experience": 8,
                "industry": "SaaS",
            }),
            0.95,
        )

    @override_settings(RESUME_LLM_PROVIDER="none", GEMINI_API_KEY="")
    def test_ai_parser_returns_empty_when_disabled(self):
        self.assertEqual(parse_resume_with_llm("some resume text"), {})

    @override_settings(RESUME_LLM_PROVIDER="gemini", GEMINI_API_KEY="")
    def test_ai_parser_returns_empty_when_key_missing(self):
        # Provider enabled but no key -> graceful no-op.
        self.assertEqual(parse_resume_with_llm("some resume text"), {})

    def test_ai_parser_falls_back_to_secondary_model_on_503(self):
        # Primary model 503s -> fallback model returns a valid payload.
        # parse_with_llm must surface the fallback's result and clear the
        # last-error marker.
        from google.api_core import exceptions as gexc

        call_log: list[str] = []

        def fake_generative_model(name, generation_config=None):
            call_log.append(name)
            instance = mock.MagicMock()
            if name == "primary-model":
                instance.generate_content.side_effect = gexc.ServiceUnavailable(
                    "model overloaded"
                )
            else:
                response = mock.MagicMock()
                response.text = (
                    '{"full_name": "Alice Ng", "current_designation": "Senior Engineer", '
                    '"industry": "SaaS", "skills": ["Python", "Django"], '
                    '"education_highlights": ["B.Tech"], '
                    '"key_achievements": ["Built core platform"]}'
                )
                instance.generate_content.return_value = response
            return instance

        with override_settings(
            RESUME_LLM_PROVIDER="gemini",
            GEMINI_API_KEY="fake-key",
            RESUME_LLM_MODEL="primary-model",
            RESUME_LLM_FALLBACK_MODEL="fallback-model",
            RESUME_LLM_TIMEOUT_SECONDS=6,
            RESUME_LLM_MAX_RETRIES=1,
        ), mock.patch(
            "google.generativeai.GenerativeModel",
            side_effect=fake_generative_model,
        ), mock.patch("google.generativeai.configure"):
            result = parse_resume_with_llm("some resume text here")

        self.assertEqual(call_log, ["primary-model", "fallback-model"])
        self.assertEqual(result.get("full_name"), "Alice Ng")
        self.assertEqual(result.get("current_designation"), "Senior Engineer")
        self.assertEqual(result.get("industry"), "SaaS")
        self.assertIn("Python", result.get("skills", []))
        self.assertEqual(result.get("education_highlights"), ["B.Tech"])
        self.assertEqual(result.get("key_achievements"), ["Built core platform"])
        self.assertEqual(get_last_error(), "")

    def test_ai_parser_returns_empty_and_records_reason_when_all_models_fail(self):
        # Both primary and fallback fail with DeadlineExceeded -> parse_with_llm
        # degrades to {} and records the error reason so the pipeline can
        # surface it in the response warnings.
        from google.api_core import exceptions as gexc

        def always_timeout(name, generation_config=None):
            instance = mock.MagicMock()
            instance.generate_content.side_effect = gexc.DeadlineExceeded(
                "504 timed out"
            )
            return instance

        with override_settings(
            RESUME_LLM_PROVIDER="gemini",
            GEMINI_API_KEY="fake-key",
            RESUME_LLM_MODEL="primary-model",
            RESUME_LLM_FALLBACK_MODEL="fallback-model",
            RESUME_LLM_TIMEOUT_SECONDS=6,
        ), mock.patch(
            "google.generativeai.GenerativeModel",
            side_effect=always_timeout,
        ), mock.patch("google.generativeai.configure"):
            result = parse_resume_with_llm("some resume text here")

        self.assertEqual(result, {})
        self.assertIn("DeadlineExceeded", get_last_error())

    def test_pipeline_skips_llm_when_title_and_company_missing(self):
        uploaded = build_txt_upload(
            "\n".join([
                "Alice Thompson",
                "alice.t@example.com",
                "+91 12345 67890",
                "Python, Django, PostgreSQL",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}) as llm_mock:
            result = resume_pipeline.run_resume_pipeline(uploaded)

        llm_mock.assert_not_called()
        self.assertFalse(result["source"]["ai"])
        self.assertEqual(result["fields"]["full_name"], "Alice Thompson")
        self.assertEqual(result["fields"]["primary_email"], "alice.t@example.com")

    def test_is_weak_triggers_on_suspicious_name(self):
        # Low critical count + suspicious name stays weak.
        self.assertTrue(resume_pipeline._is_weak({
            "full_name": "PROFESSIONAL SNAPSHOT",
            "primary_email": "a@b.com",
        }))
        # Suspicious name stays weak even when other critical fields are populated.
        self.assertTrue(resume_pipeline._is_weak({
            "full_name": "PROFESSIONAL SNAPSHOT",
            "primary_email": "a@b.com",
            "phone": "+911",
            "skills": ["Python"],
        }))
        # Sanity check: a real-looking name with the same other fields is strong.
        self.assertFalse(resume_pipeline._is_weak({
            "full_name": "Sanjay Gupta",
            "primary_email": "a@b.com",
            "phone": "+911",
            "current_title": "Engineer",
            "current_company": "Acme",
            "skills": ["Python"],
        }))

    def test_is_weak_missing_name_with_three_other_fields(self):
        """Regression: email + phone + skills must still trigger LLM when name is empty."""
        rule_fields = {
            "primary_email": "sanjaygupta.20646@gmail.com",
            "phone": "+91 98745 31293",
            "skills": ["Python", "Leadership"],
        }
        self.assertTrue(resume_pipeline._is_weak(rule_fields))
        is_weak, reason = resume_pipeline.evaluate_parse_strength(rule_fields)
        self.assertTrue(is_weak)
        self.assertEqual(reason, "missing_full_name")

    def test_pipeline_triggers_llm_when_name_missing_despite_contact_fields(self):
        uploaded = build_txt_upload(
            "\n".join([
                "sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
                "Skills: Python, Leadership, Strategy",
                "Defence Consultant",
            ])
        )

        llm_result = {"full_name": "Colonel Sanjay Gupta"}
        with mock.patch(
            "apps.candidates.services.resume_pipeline.parse_resume_with_llm",
            return_value=llm_result,
        ) as llm_mock:
            result = resume_pipeline.run_resume_pipeline(uploaded)

        llm_mock.assert_called_once()
        self.assertTrue(result["source"]["ai"])
        self.assertEqual(result["fields"]["full_name"], "Colonel Sanjay Gupta")
        self.assertEqual(
            result["field_metadata"]["full_name"]["source"],
            "ai",
        )

    def test_field_metadata_populated_for_rule_extracted_name(self):
        uploaded = build_txt_upload(
            "\n".join([
                "Colonel Sanjay Gupta",
                "sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = resume_pipeline.run_resume_pipeline(uploaded)

        self.assertEqual(result["fields"]["full_name"], "Colonel Sanjay Gupta")
        self.assertIn("full_name", result["field_metadata"])
        self.assertEqual(result["field_metadata"]["full_name"]["source"], "rules")
        self.assertGreater(result["field_metadata"]["full_name"]["confidence"], 0)

    def test_merge_replaces_suspicious_full_name_with_ai(self):
        rule_fields = {
            "full_name": "PROFESSIONAL SNAPSHOT",
            "primary_email": "sanjay@example.com",
            "phone": "+91 98745 31293",
        }
        ai_fields = {
            "full_name": "Sanjay Gupta",
            "primary_email": "ai.wrong@example.com",  # must NOT overwrite rule
        }

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(merged["full_name"], "Sanjay Gupta")
        self.assertEqual(merged["primary_email"], "sanjay@example.com")

    def test_merge_preserves_honorific_upgrade_from_ai_name(self):
        rule_fields = {"full_name": "Sanjay Gupta"}
        ai_fields = {"full_name": "Colonel Sanjay Gupta"}

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(merged["full_name"], "Colonel Sanjay Gupta")

    def test_rule_parser_extracts_explicit_years_of_experience_phrase(self):
        uploaded = build_txt_upload(
            "\n".join([
                "Jane Doe",
                "jane@example.com",
                "Total Experience: 6 years",
            ])
        )

        with mock.patch("apps.candidates.services.resume_pipeline.parse_resume_with_llm", return_value={}):
            result = parse_resume_upload(uploaded)

        self.assertEqual(result["fields"]["years_of_experience"], 6.0)

    def test_merge_does_not_override_rule_years_with_ai_guess(self):
        rule_fields = {"years_of_experience": 2.5}
        ai_fields = {"years_of_experience": 30}

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(merged["years_of_experience"], 2.5)

    def test_merge_does_not_use_ai_years_when_rules_missing(self):
        rule_fields = {}
        ai_fields = {"years_of_experience": 30}

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertNotIn("years_of_experience", merged)

    def test_merge_prefers_explicit_ai_designation_over_rule_placeholder_copy(self):
        rule_fields = {
            "current_title": "COL, Assistant Director, Planning & Coordination",
            "current_designation": "COL, Assistant Director, Planning & Coordination",
        }
        ai_fields = {
            "current_designation": "Assistant Director - Planning & Coordination",
        }

        merged = resume_pipeline._merge(rule_fields, ai_fields)

        self.assertEqual(
            merged["current_designation"],
            "Assistant Director - Planning & Coordination",
        )

    def test_parse_resume_uses_cache_for_identical_upload(self):
        text = "\n".join([
            "Jane Doe",
            "jane@example.com",
            "+91 98765 43210",
            "Senior Engineer at Example Labs",
            "Skills: Python, Django",
        ])
        rule_fields = {
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
            "phone": "+91 98765 43210",
            "current_title": "Senior Engineer",
            "current_company": "Example Labs",
            "skills": ["Python", "Django"],
        }

        first_upload = build_txt_upload(text)
        second_upload = build_txt_upload(text)

        with mock.patch.object(
            resume_parser,
            "extract_resume_text",
            return_value=text,
        ) as extract_mock, mock.patch.object(
            resume_parser,
            "parse_candidate_fields_from_text",
            return_value=rule_fields,
        ):
            first = resume_pipeline.run_resume_pipeline(first_upload)
            second = resume_pipeline.run_resume_pipeline(second_upload)

        self.assertEqual(extract_mock.call_count, 1)
        self.assertEqual(first, second)

    def test_resume_cache_key_changes_when_model_setting_changes(self):
        text = "\n".join([
            "Jane Doe",
            "jane@example.com",
            "+91 98765 43210",
            "Senior Engineer at Example Labs",
            "Skills: Python, Django",
        ])
        rule_fields = {
            "full_name": "Jane Doe",
            "primary_email": "jane@example.com",
            "phone": "+91 98765 43210",
            "current_title": "Senior Engineer",
            "current_company": "Example Labs",
            "skills": ["Python", "Django"],
        }

        with mock.patch.object(
            resume_parser,
            "extract_resume_text",
            return_value=text,
        ) as extract_mock, mock.patch.object(
            resume_parser,
            "parse_candidate_fields_from_text",
            return_value=rule_fields,
        ):
            with override_settings(RESUME_LLM_MODEL="model-a", RESUME_PARSE_CACHE_VERSION="test-v1"):
                resume_pipeline.run_resume_pipeline(build_txt_upload(text))
            with override_settings(RESUME_LLM_MODEL="model-b", RESUME_PARSE_CACHE_VERSION="test-v1"):
                resume_pipeline.run_resume_pipeline(build_txt_upload(text))

        self.assertEqual(extract_mock.call_count, 2)

    def test_parse_response_includes_diagnostics_for_missing_name_llm_failure(self):
        uploaded = build_txt_upload(
            "\n".join([
                "sanjaygupta.20646@gmail.com",
                "+91 98745 31293",
            ])
        )
        suspended_error = (
            "PermissionDenied: 403 Permission denied: Consumer 'api_key:AIzaSySecretKey123' "
            "has been suspended. [reason: \"CONSUMER_SUSPENDED\"]"
        )

        with mock.patch(
            "apps.candidates.services.resume_pipeline.parse_resume_with_llm",
            return_value={},
        ), mock.patch(
            "apps.candidates.services.resume_pipeline.get_last_error",
            return_value=suspended_error,
        ), mock.patch(
            "apps.candidates.services.resume_pipeline.is_provider_configured",
            return_value=True,
        ):
            result = resume_pipeline.run_resume_pipeline(uploaded)

        diagnostics = result["diagnostics"]
        self.assertEqual(diagnostics["parse_strength"], "weak")
        self.assertEqual(diagnostics["weak_reason"], "missing_full_name")
        self.assertTrue(diagnostics["llm"]["attempted"])
        self.assertFalse(diagnostics["llm"]["succeeded"])
        self.assertEqual(diagnostics["llm"]["error"]["code"], "CONSUMER_SUSPENDED")
        self.assertIn("***REDACTED***", diagnostics["llm"]["error"]["detail"])
        self.assertNotIn("AIzaSySecretKey123", str(result))
        self.assertIn("full_name", diagnostics["missing_critical_fields"])
        self.assertEqual(diagnostics["confidence_percent"], 25)
        self.assertIn("confidence_breakdown", diagnostics)
        self.assertEqual(diagnostics["confidence_breakdown"]["primary_email"], 1.0)
        self.assertTrue(result["source"]["ai_attempted"])
        self.assertFalse(result["source"]["ai"])
        self.assertIn("Gemini API key suspended", result["warnings"][0])

    def test_confidence_breakdown_matches_overall_confidence(self):
        fields = {
            "primary_email": "sanjaygupta.20646@gmail.com",
            "phone": "+91 98745 31293",
        }
        breakdown = resume_pipeline._confidence_breakdown(fields)
        self.assertEqual(breakdown["primary_email"], 1.0)
        self.assertEqual(breakdown["phone"], 1.0)
        self.assertEqual(breakdown["full_name"], 0.0)
        self.assertEqual(resume_pipeline._confidence(fields), 0.25)


class ResumeParseDiagnosticsTests(SimpleTestCase):
    def test_classify_consumer_suspended_error(self):
        from apps.candidates.services.resume_parse_diagnostics import classify_llm_error

        error = classify_llm_error(
            "PermissionDenied: 403 Consumer 'api_key:AIzaSySecretKey123' has been suspended. "
            "[reason: \"CONSUMER_SUSPENDED\"]"
        )
        self.assertEqual(error["code"], "CONSUMER_SUSPENDED")
        self.assertIn("***REDACTED***", error["detail"])


class ResumePdfFallbackTests(APITestCase):
    """Pdfplumber-first, pypdf-fallback behavior."""

    def test_pdf_extractor_falls_back_to_pypdf_when_pdfplumber_fails(self):
        from core.parsing.utils import _extract_pdf_text

        class DummyPage:
            def extract_text(self):
                return "Jane Doe\njane@example.com"

        class DummyReader:
            pages = [DummyPage()]

        uploaded = SimpleUploadedFile("broken.pdf", b"%PDF-1.4 broken", content_type="application/pdf")

        with mock.patch(
            "pdfplumber.open", side_effect=RuntimeError("boom")
        ), mock.patch(
            "core.parsing.utils.PdfReader", return_value=DummyReader()
        ):
            text = _extract_pdf_text(uploaded)

        self.assertIn("Jane Doe", text)
        self.assertIn("jane@example.com", text)
