"""
Cross-platform multiprocessing bootstrap.

Standardizes on ``spawn`` so resume extraction subprocesses behave consistently
on macOS, Windows, Linux, Docker, and production servers without relying on
Linux ``fork`` semantics.
"""

from __future__ import annotations

import multiprocessing
import os
import sys

_CONFIGURED = False
_MACOS_FORK_SAFETY_CONFIGURED = False


def configure_macos_fork_safety() -> None:
    """
    Reduce SIGSEGV risk when Django runserver reloads on macOS.

    Must run before importing gRPC (google-generativeai) or other native libs.
    """
    global _MACOS_FORK_SAFETY_CONFIGURED
    if _MACOS_FORK_SAFETY_CONFIGURED or sys.platform != "darwin":
        return
    os.environ.setdefault("OBJC_DISABLE_INITIALIZE_FORK_SAFETY", "YES")
    os.environ.setdefault("GRPC_ENABLE_FORK_SUPPORT", "1")
    _MACOS_FORK_SAFETY_CONFIGURED = True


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
