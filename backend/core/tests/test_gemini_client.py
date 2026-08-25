"""Tests for centralized Gemini client configuration and retry behavior."""

from unittest import mock

from django.test import SimpleTestCase, override_settings

from core.ai.gemini_client import (
    GeminiCallError,
    get_configured_gemini_models,
    is_model_not_found_error,
    is_non_retryable_gemini_error,
    is_retryable_gemini_error,
)


class GeminiConfigTests(SimpleTestCase):
    @override_settings(
        RESUME_LLM_MODEL="gemini-2.5-flash-lite",
        RESUME_LLM_FALLBACK_MODEL="gemini-3.1-flash-lite",
    )
    def test_get_configured_gemini_models(self):
        models = get_configured_gemini_models()
        self.assertEqual(models, ["gemini-2.5-flash-lite", "gemini-3.1-flash-lite"])

    @override_settings(RESUME_LLM_MODEL="gemini-2.5-flash-lite", RESUME_LLM_FALLBACK_MODEL="")
    def test_fallback_empty_omitted(self):
        self.assertEqual(get_configured_gemini_models(), ["gemini-2.5-flash-lite"])


class GeminiErrorClassificationTests(SimpleTestCase):
    def test_429_is_retryable(self):
        self.assertTrue(is_retryable_gemini_error(Exception("429 quota exceeded")))

    def test_404_model_not_found_is_non_retryable(self):
        exc = Exception("404 models/gemini-2.0-flash is not found")
        self.assertTrue(is_model_not_found_error(exc))
        self.assertTrue(is_non_retryable_gemini_error(exc))
        self.assertFalse(is_retryable_gemini_error(exc))

    def test_auth_error_non_retryable(self):
        exc = Exception("401 API key not valid")
        self.assertTrue(is_non_retryable_gemini_error(exc))
        self.assertFalse(is_retryable_gemini_error(exc))


class GenerateJsonContentTests(SimpleTestCase):
    @override_settings(
        GEMINI_API_KEY="test-key",
        RESUME_LLM_MODEL="primary-model",
        RESUME_LLM_FALLBACK_MODEL="fallback-model",
        RESUME_LLM_MAX_RETRIES=2,
        RESUME_LLM_TIMEOUT_SECONDS=12,
    )
    @mock.patch("core.ai.gemini_client.configure_gemini_api", return_value=True)
    @mock.patch("core.ai.gemini_client._call_model_once")
    def test_retries_primary_on_429_then_succeeds(self, mock_call, _mock_configure):
        mock_call.side_effect = [Exception("429 quota exceeded"), '{"ok": true}']
        from core.ai.gemini_client import generate_json_content

        with mock.patch("core.ai.gemini_client.time.sleep"):
            result = generate_json_content("prompt")

        self.assertEqual(result.model_name, "primary-model")
        self.assertEqual(mock_call.call_count, 2)

    @override_settings(
        GEMINI_API_KEY="test-key",
        RESUME_LLM_MODEL="primary-model",
        RESUME_LLM_FALLBACK_MODEL="fallback-model",
        RESUME_LLM_MAX_RETRIES=1,
        RESUME_LLM_TIMEOUT_SECONDS=12,
    )
    @mock.patch("core.ai.gemini_client.configure_gemini_api", return_value=True)
    @mock.patch("core.ai.gemini_client._call_model_once")
    def test_404_on_primary_falls_back_without_retry(self, mock_call, _mock_configure):
        mock_call.side_effect = [
            Exception("404 models/gemini-2.0-flash is not found"),
            '{"ok": true}',
        ]
        from core.ai.gemini_client import generate_json_content

        result = generate_json_content("prompt")
        self.assertEqual(result.model_name, "fallback-model")
        self.assertEqual(mock_call.call_count, 2)

    @override_settings(
        GEMINI_API_KEY="test-key",
        RESUME_LLM_MODEL="primary-model",
        RESUME_LLM_FALLBACK_MODEL="",
        RESUME_LLM_MAX_RETRIES=1,
    )
    @mock.patch("core.ai.gemini_client.configure_gemini_api", return_value=True)
    @mock.patch("core.ai.gemini_client._call_model_once", side_effect=Exception("401 invalid key"))
    def test_raises_gemini_call_error_when_exhausted(self, _mock_call, _mock_configure):
        from core.ai.gemini_client import generate_json_content

        with self.assertRaises(GeminiCallError):
            generate_json_content("prompt")
