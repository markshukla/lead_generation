"""Tests for request logging JSON formatter."""

import logging
from unittest import mock

from django.test import SimpleTestCase, override_settings

from core.middleware.request_logging import AppJsonFormatter


class AppJsonFormatterTests(SimpleTestCase):
    @override_settings(ENVIRONMENT="production")
    def test_env_field_uses_django_settings(self):
        formatter = AppJsonFormatter()
        record = logging.LogRecord(
            name="test.logger",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="hello",
            args=(),
            exc_info=None,
        )
        output = {}
        formatter.add_fields(output, record, {})
        self.assertEqual(output["env"], "production")

    @override_settings(ENVIRONMENT="development")
    def test_env_field_development(self):
        formatter = AppJsonFormatter()
        record = logging.LogRecord(
            name="test.logger",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="hello",
            args=(),
            exc_info=None,
        )
        output = {}
        formatter.add_fields(output, record, {})
        self.assertEqual(output["env"], "development")

    @override_settings(ENVIRONMENT="production")
    def test_env_ignores_raw_os_environ_when_settings_differ(self):
        formatter = AppJsonFormatter()
        record = logging.LogRecord(
            name="test.logger",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="hello",
            args=(),
            exc_info=None,
        )
        output = {}
        with mock.patch.dict("os.environ", {"ENVIRONMENT": "development"}):
            formatter.add_fields(output, record, {})
        self.assertEqual(output["env"], "production")
