#!/usr/bin/env python3
import os
import sys

from core.multiprocessing_utils import configure_macos_fork_safety, configure_spawn_safe_multiprocessing

configure_macos_fork_safety()


def main():
    default_env = "dev"
    default_port = "8000"
    default_command = ["runserver", default_port]

    settings_map = {
        "dev": "config.settings.dev",
        "prod": "config.settings.prod",
        "test": "config.settings.test"
    }

    args = sys.argv[1:]  # skip manage.py

    # Shortcut: run <env> [--stable]
    # --stable disables autoreload (use if macOS still shows "Python quit unexpectedly").
    if args and args[0].lower() == "run":
        run_args = [a for a in args[1:] if a != "--stable"]
        if len(run_args) > 0 and run_args[0].lower() in settings_map:
            env = run_args[0].lower()
        else:
            env = default_env
            if args[1:] and "--stable" not in args[1:]:
                print(f"Unknown or missing environment, defaulting to {default_env}")
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", settings_map[env])

        command = list(default_command)
        if "--stable" in args[1:] or os.environ.get("DJANGO_RUNSERVER_NORELOAD") == "1":
            command.append("--noreload")
        sys.argv = [sys.argv[0]] + command
    else:
        if args and args[0] == "test":
            os.environ.setdefault("DJANGO_SETTINGS_MODULE", settings_map["test"])
        else:
            os.environ.setdefault("DJANGO_SETTINGS_MODULE", settings_map[default_env])

    configure_spawn_safe_multiprocessing()

    from django.core.management import execute_from_command_line
    execute_from_command_line(sys.argv)

if __name__ == "__main__":
    main()