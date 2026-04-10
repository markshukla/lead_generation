#!/usr/bin/env bash
# ==============================================================
# entrypoint.sh — Docker container entrypoint
#
# Modes (set via ENTRYPOINT_MODE env var):
#   server     — (default) wait for DB → migrate → collectstatic → gunicorn
#   migrate    — run migrations only, then exit
#   collectstatic — collect static files only, then exit
#   shell      — drop into Django shell
# ==============================================================
set -euo pipefail

ENTRYPOINT_MODE="${ENTRYPOINT_MODE:-server}"
DB_WAIT_MAX="${DB_WAIT_MAX:-30}"

# ── Wait for PostgreSQL ──────────────────────────────────────
wait_for_db() {
    local elapsed=0

    echo "[entrypoint] Waiting for PostgreSQL (max ${DB_WAIT_MAX}s)..."

    until python -c "
import os, psycopg2
psycopg2.connect(
    dbname=os.environ['DATABASE_NAME'],
    user=os.environ['DATABASE_USER'],
    password=os.environ['DATABASE_PASSWORD'],
    host=os.environ['DATABASE_HOST'],
    port=os.environ.get('DATABASE_PORT', '5432'),
)
" 2>/dev/null; do
        elapsed=$((elapsed + 2))
        if [ "$elapsed" -ge "$DB_WAIT_MAX" ]; then
            echo "[entrypoint] ERROR: PostgreSQL not reachable after ${DB_WAIT_MAX}s" >&2
            exit 1
        fi
        echo "  PostgreSQL not ready — retrying in 2s... (${elapsed}/${DB_WAIT_MAX}s)"
        sleep 2
    done

    echo "[entrypoint] PostgreSQL is ready."
}

# ── Mode dispatch ─────────────────────────────────────────────
case "$ENTRYPOINT_MODE" in

    migrate)
        wait_for_db
        echo "[entrypoint] Running migrations..."
        python manage.py migrate --noinput
        echo "[entrypoint] Migrations complete."
        exit 0
        ;;

    collectstatic)
        echo "[entrypoint] Collecting static files..."
        python manage.py collectstatic --noinput
        echo "[entrypoint] Static files collected."
        exit 0
        ;;

    shell)
        wait_for_db
        exec python manage.py shell
        ;;

    server)
        wait_for_db

        echo "[entrypoint] Running migrations..."
        python manage.py migrate --noinput

        echo "[entrypoint] Collecting static files..."
        python manage.py collectstatic --noinput

        echo "[entrypoint] Starting Gunicorn (workers=${GUNICORN_WORKERS:-3})..."
        exec gunicorn config.settings.wsgi:application \
            --bind 0.0.0.0:8000 \
            --workers "${GUNICORN_WORKERS:-3}" \
            --threads "${GUNICORN_THREADS:-2}" \
            --timeout "${GUNICORN_TIMEOUT:-120}" \
            --graceful-timeout 30 \
            --max-requests 1000 \
            --max-requests-jitter 50 \
            --preload \
            --access-logfile - \
            --error-logfile - \
            --log-level info
        ;;

    *)
        echo "[entrypoint] ERROR: Unknown ENTRYPOINT_MODE='${ENTRYPOINT_MODE}'" >&2
        echo "  Valid modes: server, migrate, collectstatic, shell" >&2
        exit 1
        ;;
esac
