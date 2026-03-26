#!/usr/bin/env bash

# ==============================================================
# deploy_ec2.sh — Simple local -> EC2 backend deploy
#
# Uses values from .env.prod:
#   EC2_USER, EC2_IP, KEY_PATH, REPO_URL, BRANCH
# Optional:
#   REMOTE_APP_DIR, DJANGO_SETTINGS_MODULE, WSGI_APP_MODULE,
#   SERVICE_NAME, NGINX_SERVICE, NGINX_SITE_NAME, NGINX_SERVER_NAME,
#   BACKEND_PORT, GUNICORN_BIND, GUNICORN_WORKERS, GUNICORN_THREADS,
#   GUNICORN_TIMEOUT, STATIC_ROOT, MEDIA_ROOT, HEALTHCHECK_URL
# ==============================================================

set -eEuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROJECT_DIR}/.env.prod"

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log() {
    local scope="$1"
    local color="$2"
    shift 2
    echo -e "${color}[${scope} $(date +%H:%M:%S)] $*${NC}"
}

log_info()  { log "LOCAL" "${GREEN}" "$@"; }
log_warn()  { log "LOCAL" "${YELLOW}" "$@"; }
log_error() { log "LOCAL" "${RED}" "$@" >&2; }
die()       { log_error "$*"; exit 1; }

emit_remote_logging_helpers() {
    cat <<EOF
GREEN=$(printf '%q' "${GREEN}")
RED=$(printf '%q' "${RED}")
YELLOW=$(printf '%q' "${YELLOW}")
CYAN=$(printf '%q' "${CYAN}")
NC=$(printf '%q' "${NC}")

log() {
    local scope="\$1"
    local color="\$2"
    shift 2
    echo -e "\${color}[\${scope} \$(date +%H:%M:%S)] \$*\${NC}"
}

log_info()  { log "REMOTE" "\${GREEN}" "\$@"; }
log_warn()  { log "REMOTE" "\${YELLOW}" "\$@"; }
log_error() { log "REMOTE" "\${RED}" "\$@" >&2; }
die()       { log_error "\$*"; exit 1; }
EOF
}

cleanup() {
    local exit_code=$?
    if [ "$exit_code" -ne 0 ]; then
        log_error "Deploy failed with exit code ${exit_code}"
    else
        log_info "Deploy completed successfully"
    fi
}

trap cleanup EXIT

require_command() {
    local cmd="$1"
    command -v "${cmd}" >/dev/null 2>&1 || die "Missing required local command: ${cmd}"
}

load_local_env() {
    [ -f "${ENV_FILE}" ] || die "Missing ${ENV_FILE}"

    set -a
    # shellcheck disable=SC1090
    source "${ENV_FILE}"
    set +a
}

resolve_config() {
    : "${EC2_USER:?EC2_USER missing in .env.prod}"
    : "${EC2_IP:?EC2_IP missing in .env.prod}"
    : "${KEY_PATH:?KEY_PATH missing in .env.prod}"
    : "${REPO_URL:?REPO_URL missing in .env.prod}"
    : "${BRANCH:?BRANCH missing in .env.prod}"

    KEY_PATH="${KEY_PATH/#\~/${HOME}}"
    [ -f "${KEY_PATH}" ] || die "SSH key not found: ${KEY_PATH}"

    local repo_name
    repo_name="$(basename "${REPO_URL%.git}")"
    DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-config.settings.prod}"
    WSGI_APP_MODULE="${WSGI_APP_MODULE:-config.wsgi:application}"
    BACKEND_PORT="${BACKEND_PORT:-8000}"
    GUNICORN_BIND="${GUNICORN_BIND:-0.0.0.0:${BACKEND_PORT}}"
    GUNICORN_WORKERS="${GUNICORN_WORKERS:-3}"
    GUNICORN_THREADS="${GUNICORN_THREADS:-2}"
    GUNICORN_TIMEOUT="${GUNICORN_TIMEOUT:-120}"
    SERVICE_NAME="${SERVICE_NAME:-${repo_name}-gunicorn}"
    NGINX_SERVICE="${NGINX_SERVICE:-nginx}"
    NGINX_SITE_NAME="${NGINX_SITE_NAME:-${repo_name}}"
    NGINX_SERVER_NAME="${NGINX_SERVER_NAME:-_}"
    HEALTHCHECK_URL="${HEALTHCHECK_URL:-http://127.0.0.1:${BACKEND_PORT}/health/}"
    REMOTE_APP_DIR="${REMOTE_APP_DIR:-/home/${EC2_USER}/${repo_name}}"
    REMOTE_ENV_FILE="${REMOTE_APP_DIR}/.env.prod"
    STATIC_ROOT="${STATIC_ROOT:-${REMOTE_APP_DIR}/staticfiles}"
    MEDIA_ROOT="${MEDIA_ROOT:-${REMOTE_APP_DIR}/media}"
}

preflight() {
    log_info "Running local preflight checks..."
    require_command ssh
    require_command scp
    require_command git
}

ssh_cmd() {
    ssh -i "${KEY_PATH}" \
        -o BatchMode=yes \
        -o StrictHostKeyChecking=accept-new \
        "${EC2_USER}@${EC2_IP}" "$@"
}

scp_cmd() {
    scp -i "${KEY_PATH}" \
        -o BatchMode=yes \
        -o StrictHostKeyChecking=accept-new \
        "$@"
}

ssh_tty_cmd() {
    ssh -tt -i "${KEY_PATH}" \
        -o BatchMode=yes \
        -o StrictHostKeyChecking=accept-new \
        "${EC2_USER}@${EC2_IP}" "$@"
}

check_ec2_connection() {
    log_info "1/8 Connecting to EC2..."
    ssh_cmd "echo 'EC2 connection OK: ' \$(hostname)"
}

sync_code() {
    log_info "2/8 Pulling latest code from git on EC2..."

    ssh_tty_cmd "bash -s" <<EOF
set -eEuo pipefail
REPO_URL=$(printf '%q' "${REPO_URL}")
BRANCH=$(printf '%q' "${BRANCH}")
REMOTE_APP_DIR=$(printf '%q' "${REMOTE_APP_DIR}")

if [ ! -d "\${REMOTE_APP_DIR}" ]; then
    mkdir -p "\$(dirname "\${REMOTE_APP_DIR}")"
    git clone --branch "\${BRANCH}" "\${REPO_URL}" "\${REMOTE_APP_DIR}"
else
    cd "\${REMOTE_APP_DIR}"
    if [ ! -d .git ]; then
        echo "[REMOTE ERROR] \${REMOTE_APP_DIR} exists but is not a git repo" >&2
        exit 1
    fi
    git fetch origin "\${BRANCH}"
    git checkout "\${BRANCH}"
    git pull --ff-only origin "\${BRANCH}"
fi
EOF
}

ensure_remote_env() {
    log_info "5/8 Ensuring .env.prod exists on EC2..."

    if ssh_cmd "[ -f $(printf '%q' "${REMOTE_ENV_FILE}") ]"; then
        log_info "Remote .env.prod already exists; keeping existing file."
        return
    fi

    log_warn "Remote .env.prod not found. Uploading local .env.prod ..."
    scp_cmd "${ENV_FILE}" "${EC2_USER}@${EC2_IP}:${REMOTE_ENV_FILE}"
}

run_remote_deploy() {
    log_info "3-8/8 Running remote setup, DB check, migrations, and server start..."

    ssh_tty_cmd "bash -s" <<EOF
set -eEuo pipefail

$(emit_remote_logging_helpers)

health_check() {
    local url="\$1"
    local attempts="\${2:-10}"
    local pause="\${3:-2}"

    python - "\${url}" "\${attempts}" "\${pause}" <<'PY'
import sys
import time
from urllib.request import urlopen
from urllib.error import URLError, HTTPError

url = sys.argv[1]
attempts = int(sys.argv[2])
pause = int(sys.argv[3])
last_error = None
for attempt in range(1, attempts + 1):
    try:
        with urlopen(url, timeout=5) as response:
            body = response.read().decode("utf-8", "ignore")
            if response.status == 200:
                print(f"Health check OK on attempt {attempt}: {body}")
                sys.exit(0)
            last_error = f"unexpected status {response.status}: {body}"
    except (URLError, HTTPError) as exc:
        last_error = str(exc)
    time.sleep(pause)
raise SystemExit(f"Health check failed for {url}: {last_error}")
PY
}

SUDO=""
if [ "\$(id -u)" -eq 0 ]; then
    log_info "Running as root; sudo not required."
elif sudo -n true >/dev/null 2>&1; then
    log_info "Passwordless sudo is available."
    SUDO="sudo"
else
    log_warn "Passwordless sudo is not configured. You may be prompted for your sudo password once."
    sudo -v || die "sudo authentication failed. Please ensure this user has sudo access."
    SUDO="sudo"
    (
        while true; do
            sudo -n true >/dev/null 2>&1 || exit
            sleep 50
        done
    ) &
    SUDO_KEEPALIVE_PID=\$!
    trap 'kill "\${SUDO_KEEPALIVE_PID:-0}" >/dev/null 2>&1 || true' EXIT
fi

run_root() {
    if [ -n "\${SUDO}" ]; then
        "\${SUDO}" "\$@"
    else
        "\$@"
    fi
}

run_as_postgres() {
    if [ -n "\${SUDO}" ]; then
        "\${SUDO}" -u postgres "\$@"
    else
        runuser -u postgres -- "\$@"
    fi
}

command_exists() {
    command -v "\$1" >/dev/null 2>&1
}

apt_install() {
    if ! command_exists apt-get; then
        die "apt-get is not available; cannot auto-install: \$*"
    fi
    run_root apt-get update -y
    run_root apt-get install -y "\$@"
}

ensure_command() {
    local binary="\$1"
    shift
    local package_list=("\$@")
    if command_exists "\${binary}"; then
        return
    fi
    log_warn "\${binary} not found. Installing: \${package_list[*]}"
    apt_install "\${package_list[@]}"
    command_exists "\${binary}" || die "Install completed but '\${binary}' is still unavailable"
}

ensure_python_module() {
    local module_name="\$1"
    local package_name="\$2"
    if python -c "import \${module_name}" >/dev/null 2>&1; then
        return
    fi
    log_warn "Python module '\${module_name}' missing. Installing \${package_name}..."
    python -m pip install "\${package_name}"
    python -c "import \${module_name}" >/dev/null 2>&1 || die "Failed to import '\${module_name}' after installing \${package_name}"
}

reload_or_restart_service() {
    local service_name="\$1"
    if ! run_root systemctl list-unit-files "\${service_name}.service" >/dev/null 2>&1; then
        log_warn "Service \${service_name}.service not found."
        return 1
    fi
    run_root systemctl enable "\${service_name}" >/dev/null 2>&1 || true
    run_root systemctl reload "\${service_name}" || run_root systemctl restart "\${service_name}"
}

is_local_database_host() {
    local host="\${DATABASE_HOST:-}"
    local primary_ip=""
    local fqdn=""
    primary_ip="\$(hostname -I 2>/dev/null | awk '{print \$1}')"
    fqdn="\$(hostname -f 2>/dev/null || hostname 2>/dev/null || true)"

    case "\${host}" in
        localhost|127.0.0.1|::1|"")
            return 0
            ;;
    esac

    if [ -n "\${primary_ip}" ] && [ "\${host}" = "\${primary_ip}" ]; then
        return 0
    fi
    if [ -n "\${fqdn}" ] && [ "\${host}" = "\${fqdn}" ]; then
        return 0
    fi
    return 1
}

ensure_postgres_local() {
    log_info "DATABASE_HOST points to this machine. Ensuring PostgreSQL server, DB, and user exist..."

    ensure_command psql postgresql-client
    if ! command_exists postgres; then
        log_warn "PostgreSQL server not found. Installing postgresql and postgresql-contrib..."
        apt_install postgresql postgresql-contrib
    fi

    if command_exists systemctl; then
        run_root systemctl enable postgresql >/dev/null 2>&1 || true
        run_root systemctl start postgresql
    fi

    run_as_postgres psql -v ON_ERROR_STOP=1 \
        -v db_user="\${DATABASE_USER}" \
        -v db_password="\${DATABASE_PASSWORD}" \
        -v db_name="\${DATABASE_NAME}" \
        postgres <<'SQL'
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'db_user') THEN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', :'db_user', :'db_password');
    ELSE
        EXECUTE format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'db_user', :'db_password');
    END IF;
END
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db_name') THEN
        EXECUTE format('CREATE DATABASE %I OWNER %I', :'db_name', :'db_user');
    END IF;
END
$$;
SQL

    run_as_postgres psql -v ON_ERROR_STOP=1 \
        -v db_user="\${DATABASE_USER}" \
        -v db_name="\${DATABASE_NAME}" \
        postgres <<'SQL'
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_database WHERE datname = :'db_name') THEN
        EXECUTE format('ALTER DATABASE %I OWNER TO %I', :'db_name', :'db_user');
    END IF;
END
$$;
SQL
}

REMOTE_APP_DIR=$(printf '%q' "${REMOTE_APP_DIR}")
REMOTE_ENV_FILE=$(printf '%q' "${REMOTE_ENV_FILE}")
DJANGO_SETTINGS_MODULE=$(printf '%q' "${DJANGO_SETTINGS_MODULE}")
WSGI_APP_MODULE=$(printf '%q' "${WSGI_APP_MODULE}")
GUNICORN_BIND=$(printf '%q' "${GUNICORN_BIND}")
GUNICORN_WORKERS=$(printf '%q' "${GUNICORN_WORKERS}")
GUNICORN_THREADS=$(printf '%q' "${GUNICORN_THREADS}")
GUNICORN_TIMEOUT=$(printf '%q' "${GUNICORN_TIMEOUT}")
SERVICE_NAME=$(printf '%q' "${SERVICE_NAME}")
NGINX_SERVICE=$(printf '%q' "${NGINX_SERVICE}")
NGINX_SITE_NAME=$(printf '%q' "${NGINX_SITE_NAME}")
NGINX_SERVER_NAME=$(printf '%q' "${NGINX_SERVER_NAME}")
HEALTHCHECK_URL=$(printf '%q' "${HEALTHCHECK_URL}")
REMOTE_RUN_USER=$(printf '%q' "${EC2_USER}")
STATIC_ROOT=$(printf '%q' "${STATIC_ROOT}")
MEDIA_ROOT=$(printf '%q' "${MEDIA_ROOT}")

cd "\${REMOTE_APP_DIR}" || die "Cannot cd into \${REMOTE_APP_DIR}"
[ -f manage.py ] || die "manage.py not found in \${REMOTE_APP_DIR}"

log_info "3/8 Checking python3 and creating .venv if needed..."
ensure_command python3 python3 python3-venv python3-pip

if [ ! -d .venv ]; then
    log_info "Creating virtual environment..."
    python3 -m venv .venv
else
    log_info "Virtual environment already exists."
fi

# shellcheck disable=SC1091
source .venv/bin/activate
log_info "Virtual environment activated."

log_info "4/8 Installing dependencies..."
python -m pip install --upgrade pip wheel
python -m pip install -r requirements/prod.txt

ensure_python_module gunicorn gunicorn
ensure_python_module psycopg2 psycopg2-binary

log_info "5/8 Checking .env.prod..."
if [ ! -f "\${REMOTE_ENV_FILE}" ]; then
    log_warn ".env.prod missing on EC2. Creating empty file..."
    touch "\${REMOTE_ENV_FILE}"
fi

set -a
# shellcheck disable=SC1090
source "\${REMOTE_ENV_FILE}"
set +a
export DJANGO_SETTINGS_MODULE

log_info "Ensuring static/media directories exist..."
mkdir -p "\${STATIC_ROOT}" "\${MEDIA_ROOT}"

log_info "6/8 Checking database tools and connectivity..."
if is_local_database_host; then
    ensure_postgres_local
elif ! command_exists psql; then
    log_warn "psql not found. Installing postgresql-client..."
    apt_install postgresql-client
fi

python - <<'PY'
import os
import psycopg2

required = ["DATABASE_NAME", "DATABASE_USER", "DATABASE_PASSWORD", "DATABASE_HOST"]
missing = [key for key in required if not os.environ.get(key)]
if missing:
    raise SystemExit(f"Missing DB env vars in .env.prod: {', '.join(missing)}")

conn = psycopg2.connect(
    dbname=os.environ["DATABASE_NAME"],
    user=os.environ["DATABASE_USER"],
    password=os.environ["DATABASE_PASSWORD"],
    host=os.environ["DATABASE_HOST"],
    port=os.environ.get("DATABASE_PORT", "5432"),
)
conn.close()
print("Database connection OK")
PY

log_info "7/8 Checking migrations and applying migrate..."
python manage.py showmigrations >/dev/null
python manage.py migrate --noinput

log_info "Collecting static files..."
python manage.py collectstatic --noinput

log_info "Running Django health check..."
python manage.py check

ensure_command nginx nginx

command_exists systemctl || die "systemctl is required for systemd-based deploys"

log_info "8/8 Configuring systemd Gunicorn service..."
run_root mkdir -p /var/log/\${SERVICE_NAME}
run_root chown -R "\${REMOTE_RUN_USER}:\${REMOTE_RUN_USER}" /var/log/\${SERVICE_NAME}

run_root tee /etc/systemd/system/\${SERVICE_NAME}.service >/dev/null <<SERVICE
[Unit]
Description=Gunicorn service for Django backend
After=network.target

[Service]
Type=simple
User=\${REMOTE_RUN_USER}
Group=\${REMOTE_RUN_USER}
WorkingDirectory=\${REMOTE_APP_DIR}
EnvironmentFile=\${REMOTE_ENV_FILE}
Environment=DJANGO_SETTINGS_MODULE=\${DJANGO_SETTINGS_MODULE}
ExecStart=\${REMOTE_APP_DIR}/.venv/bin/gunicorn \${WSGI_APP_MODULE} --bind \${GUNICORN_BIND} --workers \${GUNICORN_WORKERS} --threads \${GUNICORN_THREADS} --timeout \${GUNICORN_TIMEOUT} --access-logfile /var/log/\${SERVICE_NAME}/access.log --error-logfile /var/log/\${SERVICE_NAME}/error.log
ExecReload=/bin/kill -s HUP \$MAINPID
Restart=always
RestartSec=5
KillMode=mixed
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
SERVICE

run_root systemctl daemon-reload
run_root systemctl enable \${SERVICE_NAME}

if run_root systemctl is-active --quiet \${SERVICE_NAME}; then
    log_info "Running pre-reload health check..."
    if health_check "\${HEALTHCHECK_URL}" 2 1; then
        log_info "Pre-reload health is good. Attempting zero-downtime Gunicorn reload..."
        if ! reload_or_restart_service "\${SERVICE_NAME}"; then
            log_warn "Gunicorn reload failed, falling back to restart..."
            run_root systemctl restart \${SERVICE_NAME}
        fi
    else
        log_warn "Pre-reload health check failed. Using full Gunicorn restart instead of reload."
        run_root systemctl restart \${SERVICE_NAME}
    fi
else
    log_info "Starting Gunicorn service..."
    run_root systemctl restart \${SERVICE_NAME}
fi

log_info "Checking Gunicorn service status..."
run_root systemctl --no-pager --full status \${SERVICE_NAME} || die "Gunicorn service failed to start"

log_info "Writing nginx site config..."
run_root tee /etc/nginx/sites-available/\${NGINX_SITE_NAME} >/dev/null <<NGINX
server {
    listen 80;
    server_name \${NGINX_SERVER_NAME};
    client_max_body_size 20M;

    location /static/ {
        alias \${STATIC_ROOT}/;
        expires 30d;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    location /media/ {
        alias \${MEDIA_ROOT}/;
        expires 7d;
        add_header Cache-Control "public";
        access_log off;
    }

    location / {
        proxy_pass http://127.0.0.1:\${BACKEND_PORT};
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_http_version 1.1;
        proxy_redirect off;
        proxy_connect_timeout 60s;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
}
NGINX

run_root ln -sfn /etc/nginx/sites-available/\${NGINX_SITE_NAME} /etc/nginx/sites-enabled/\${NGINX_SITE_NAME}
if [ -f /etc/nginx/sites-enabled/default ]; then
    run_root rm -f /etc/nginx/sites-enabled/default
fi

log_info "Testing nginx config..."
run_root nginx -t || die "nginx config test failed"

if run_root systemctl list-unit-files "\${NGINX_SERVICE}.service" >/dev/null 2>&1; then
    log_info "Reloading nginx service..."
    reload_or_restart_service "\${NGINX_SERVICE}"
else
    log_warn "Nginx service \${NGINX_SERVICE}.service not found after install."
fi

log_info "Running health check: \${HEALTHCHECK_URL}"
health_check "\${HEALTHCHECK_URL}" 15 2

echo -e "\${CYAN}====================================================\${NC}"
log_info "Remote deploy finished."
echo -e "\${CYAN}App dir:\${NC} \${REMOTE_APP_DIR}"
echo -e "\${CYAN}Env file:\${NC} \${REMOTE_ENV_FILE}"
echo -e "\${CYAN}Gunicorn service:\${NC} \${SERVICE_NAME}.service"
echo -e "\${CYAN}WSGI app:\${NC} \${WSGI_APP_MODULE}"
echo -e "\${CYAN}Gunicorn logs:\${NC} /var/log/\${SERVICE_NAME}/"
echo -e "\${CYAN}Static root:\${NC} \${STATIC_ROOT}"
echo -e "\${CYAN}Media root:\${NC} \${MEDIA_ROOT}"
echo -e "\${CYAN}Nginx site:\${NC} /etc/nginx/sites-available/\${NGINX_SITE_NAME}"
echo -e "\${CYAN}Health URL:\${NC} \${HEALTHCHECK_URL}"
echo -e "\${CYAN}====================================================\${NC}"
EOF
}

main() {
    load_local_env
    resolve_config
    preflight
    check_ec2_connection
    sync_code
    ensure_remote_env
    run_remote_deploy
}

main "$@"