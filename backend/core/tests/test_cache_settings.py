from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from config.settings.base import _caches_for_redis_url


class CacheSettingsTests(SimpleTestCase):
    def test_locmem_fallback_when_redis_url_empty(self):
        caches = _caches_for_redis_url("")
        self.assertEqual(
            caches["default"]["BACKEND"],
            "django.core.cache.backends.locmem.LocMemCache",
        )
        self.assertEqual(caches["default"]["LOCATION"], "crm-project-default-cache")

    def test_locmem_fallback_when_redis_url_whitespace(self):
        caches = _caches_for_redis_url("   ")
        self.assertEqual(
            caches["default"]["BACKEND"],
            "django.core.cache.backends.locmem.LocMemCache",
        )

    def test_redis_cache_when_url_configured(self):
        redis_url = "redis://127.0.0.1:6379/2"
        caches = _caches_for_redis_url(redis_url)
        self.assertEqual(
            caches["default"]["BACKEND"],
            "django.core.cache.backends.redis.RedisCache",
        )
        self.assertEqual(caches["default"]["LOCATION"], redis_url)
        self.assertEqual(caches["default"]["KEY_PREFIX"], "crm")
        self.assertEqual(caches["default"]["TIMEOUT"], 300)

    @override_settings(
        CACHES={
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": "test-cache-settings",
            }
        }
    )
    def test_cache_set_and_get(self):
        cache.set("health-check", "ok", 60)
        self.assertEqual(cache.get("health-check"), "ok")
