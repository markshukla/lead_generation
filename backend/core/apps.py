import logging

from django.apps import AppConfig
from django.conf import settings

logger = logging.getLogger(__name__)


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "core"

    def ready(self) -> None:
        import core.checks  # noqa: F401

        if not getattr(settings, "USE_S3", False) and not getattr(settings, "USE_LOCAL_MEDIA", False):
            from core import supabase_helper

            try:
                supabase_helper.validate_supabase_config()
            except ValueError as exc:
                logger.warning(
                    "Storage backend is set to Supabase but configuration is incomplete (%s). "
                    "Set SUPABASE_* env vars or set USE_LOCAL_MEDIA=True for local dev.",
                    exc,
                )
