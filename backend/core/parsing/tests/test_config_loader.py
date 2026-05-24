from django.test import SimpleTestCase

from core.parsing.config_loader import (
    load_all_jd_section_stop_headings,
    load_experience_section_stop_words,
    load_jd_section_headings,
    load_name_banned_words,
    load_resume_section_headers,
    load_skill_keywords,
    load_title_keywords,
)


class ParsingConfigLoaderTests(SimpleTestCase):
    def test_load_skill_keywords_returns_expected_entries(self):
        skills = load_skill_keywords()
        self.assertGreater(len(skills), 0)
        self.assertIn("Python", skills)
        self.assertIn("AWS", skills)
        self.assertEqual(len(skills), 32)

    def test_load_title_keywords_returns_lowercase_frozenset(self):
        titles = load_title_keywords()
        self.assertIn("engineer", titles)
        self.assertIn("developer", titles)
        self.assertEqual(len(titles), 31)

    def test_load_name_banned_words(self):
        banned = load_name_banned_words()
        self.assertIn("resume", banned)
        self.assertIn("experience", banned)
        self.assertEqual(len(banned), 35)

    def test_load_experience_section_stop_words(self):
        stop_words = load_experience_section_stop_words()
        self.assertIn("education", stop_words)
        self.assertIn("about", stop_words)
        self.assertEqual(len(stop_words), 10)

    def test_load_resume_section_headers(self):
        headers = load_resume_section_headers()
        self.assertIn("professional", headers["header_hints"])
        self.assertIn("snapshot", headers["suspicious_name_tokens"])
        self.assertIn("work experience", headers["experience_headings"])
        self.assertEqual(len(headers["header_hints"]), 12)
        self.assertEqual(len(headers["suspicious_name_tokens"]), 20)
        self.assertEqual(len(headers["experience_headings"]), 5)

    def test_load_jd_section_headings(self):
        headings = load_jd_section_headings()
        self.assertIn("mandatory skills", headings["mandatory_skill_headings"])
        self.assertIn("nice to have", headings["optional_skill_headings"])
        self.assertIn("key responsibilities", headings["key_responsibility_headings"])
        self.assertIn("benefits", headings["metadata_stop_headings"])
        self.assertEqual(len(headings["mandatory_skill_headings"]), 11)
        self.assertEqual(len(headings["optional_skill_headings"]), 11)
        self.assertEqual(len(headings["key_responsibility_headings"]), 10)
        self.assertEqual(len(headings["metadata_stop_headings"]), 13)

    def test_load_all_jd_section_stop_headings_merges_lists(self):
        all_headings = load_all_jd_section_stop_headings()
        self.assertEqual(len(all_headings), 45)
        self.assertEqual(all_headings[0], "job title")
