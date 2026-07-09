#!/usr/bin/env python3
import os
import sys

from core.multiprocessing_utils import configure_spawn_safe_multiprocessing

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

    # Shortcut: run <env>
    if args and args[0].lower() == "run":
        if len(args) > 1 and args[1].lower() in settings_map:
            env = args[1].lower()
        else:
            env = default_env
            print(f"Unknown or missing environment, defaulting to {default_env}")
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", settings_map[env])
       
        sys.argv = [sys.argv[0]] + default_command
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