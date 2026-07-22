"""Bench Pool application configuration."""

from django.apps import AppConfig


class BenchpoolConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.benchpool"
    verbose_name = "Bench Pool"
