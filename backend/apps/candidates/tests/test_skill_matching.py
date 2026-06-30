"""Unit tests for configurable ATS skill matching."""

from django.test import SimpleTestCase

from apps.candidates.ats.config import DEFAULT_SKILLS_RULES, SkillMatchingRules
from apps.candidates.ats.helpers import (
    calculate_skills_score,
    normalize_skill_token,
    skills_match,
)


class SkillMatchingTests(SimpleTestCase):
    rules = DEFAULT_SKILLS_RULES.matching

    def test_exact_match(self):
        self.assertTrue(skills_match("Python", "Python", rules=self.rules))

    def test_normalized_case_and_punctuation(self):
        self.assertTrue(skills_match("NodeJS", "Node.js", rules=self.rules))
        self.assertTrue(skills_match("React JS", "ReactJS", rules=self.rules))
        self.assertTrue(skills_match("PostgreSQL", "postgresql", rules=self.rules))

    def test_alias_synonym_match(self):
        self.assertTrue(skills_match("JavaScript", "JS", rules=self.rules))
        self.assertTrue(skills_match("TypeScript", "TS", rules=self.rules))
        self.assertTrue(skills_match("PostgreSQL", "Postgres", rules=self.rules))
        self.assertTrue(skills_match("Node", "NodeJS", rules=self.rules))
        self.assertTrue(skills_match("C#", "C Sharp", rules=self.rules))
        self.assertTrue(skills_match("Python 3", "Python", rules=self.rules))

    def test_fuzzy_typo_match(self):
        self.assertTrue(skills_match("Python", "Pyton", rules=self.rules))
        self.assertTrue(skills_match("Python", "Pythn", rules=self.rules))
        self.assertTrue(skills_match("Django", "Djnago", rules=self.rules))
        self.assertTrue(skills_match("Kubernetes", "Kuberenetes", rules=self.rules))
        self.assertTrue(skills_match("PostgreSQL", "PostgresSQL", rules=self.rules))

    def test_false_positive_protection(self):
        self.assertFalse(skills_match("Java", "JavaScript", rules=self.rules))
        self.assertFalse(skills_match("SQL", "NoSQL", rules=self.rules))
        self.assertFalse(skills_match("C", "C++", rules=self.rules))
        self.assertFalse(skills_match("React", "Reactive", rules=self.rules))
        self.assertFalse(skills_match("Spring", "Spring Boot", rules=self.rules))

    def test_javascript_does_not_match_react(self):
        self.assertFalse(skills_match("React", "JavaScript", rules=self.rules))

    def test_calculate_skills_score_ratio(self):
        points, ratio = calculate_skills_score(
            ["Python", "Django", "JS"],
            ["Python", "Django", "React"],
            30,
            rules=DEFAULT_SKILLS_RULES,
        )
        self.assertEqual(ratio, 2 / 3)
        self.assertEqual(points, 20)

    def test_phrase_suffix_stripping_matches_role_name(self):
        points, ratio = calculate_skills_score(
            ["DevOps"],
            ["DevOps Engineering"],
            30,
            rules=DEFAULT_SKILLS_RULES,
        )
        self.assertEqual(ratio, 1.0)
        self.assertEqual(points, 30)

    def test_phrase_parenthetical_acronym_matches_short_form(self):
        points, ratio = calculate_skills_score(
            ["SRE"],
            ["Site Reliability Engineering (SRE)"],
            30,
            rules=DEFAULT_SKILLS_RULES,
        )
        self.assertEqual(ratio, 1.0)
        self.assertEqual(points, 30)

    def test_phrase_alias_matches_related_tooling(self):
        points, ratio = calculate_skills_score(
            ["AWS", "Terraform", "Prometheus"],
            [
                "Cloud Platform Engineering",
                "Infrastructure Engineering",
                "Site Reliability Engineering (SRE)",
            ],
            30,
            rules=DEFAULT_SKILLS_RULES,
        )
        self.assertEqual(ratio, 1.0)
        self.assertEqual(points, 30)

    def test_phrase_expansion_preserves_java_false_positive_guard(self):
        points, ratio = calculate_skills_score(
            ["JavaScript"],
            ["Java Engineering"],
            30,
            rules=DEFAULT_SKILLS_RULES,
        )
        self.assertEqual(ratio, 0.0)
        self.assertEqual(points, 0)

    def test_normalize_skill_token_is_deterministic(self):
        self.assertEqual(
            normalize_skill_token("Node.js", self.rules),
            normalize_skill_token("NodeJS", self.rules),
        )

    def test_fuzzy_respects_config_threshold(self):
        strict = SkillMatchingRules(
            fuzzy_enabled=True,
            fuzzy_min_similarity=0.95,
        )
        self.assertFalse(skills_match("Python", "Pyton", rules=strict))
