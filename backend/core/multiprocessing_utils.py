"""
Cross-platform multiprocessing bootstrap.

Standardizes on ``spawn`` so resume extraction subprocesses behave consistently
on macOS, Windows, Linux, Docker, and production servers without relying on
Linux ``fork`` semantics.
"""

from __future__ import annotations

import multiprocessing

_CONFIGURED = False


def configure_spawn_safe_multiprocessing() -> str:
    """
    Ensure the process uses a spawn-safe start method exactly once.

    Idempotent and safe to call from manage.py, wsgi.py, and asgi.py.
    """
    global _CONFIGURED
    if _CONFIGURED:
        return multiprocessing.get_start_method()

    method = multiprocessing.get_start_method(allow_none=True)
    if method is None:
        multiprocessing.set_start_method("spawn")
        method = "spawn"
    _CONFIGURED = True
    return method
