#!/usr/bin/env bash
set -euo pipefail

# =========================================
# Load deploy env file (monorepo backend folder)
# =========================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${DEPLOY_ENV_FILE:-$(cd "${SCRIPT_DIR}/../../backend" && pwd)/.env.prod}"
[ -f "$ENV_FILE" ] || { echo "❌ $ENV_FILE not found"; exit 1; }

set -a
source "$ENV_FILE"
set +a

# EC2 deploy server: default hard reset to origin/BRANCH (discards local npm/build edits on server).
case "${DEPLOY_GIT_RESET_HARD:-true}" in
    false|False|FALSE|0|no|No|off) DEPLOY_GIT_RESET_HARD=0 ;;
    *) DEPLOY_GIT_RESET_HARD=1 ;;
esac

REMOTE_REPO_DIR="${REMOTE_REPO_DIR:-${REMOTE_APP_DIR:-}}"
[ -n "${REMOTE_REPO_DIR:-}" ] || { echo "❌ Set REMOTE_REPO_DIR (or legacy REMOTE_APP_DIR) in deploy env file"; exit 1; }

REMOTE_BACKEND_DIR="${REMOTE_BACKEND_DIR:-}"
if [ -z "${REMOTE_BACKEND_DIR:-}" ]; then
    if [ -n "${REMOTE_APP_DIR:-}" ] && [ "$REMOTE_APP_DIR" != "$REMOTE_REPO_DIR" ]; then
        REMOTE_BACKEND_DIR="$REMOTE_APP_DIR"
    else
        REMOTE_BACKEND_DIR="${REMOTE_REPO_DIR%/}/backend"
    fi
fi

REMOTE_ENV_FILE="${REMOTE_ENV_FILE:-/home/ec2-user/configs/.env.prod}"
EFFECTIVE_WSGI_APP_MODULE="${WSGI_APP_MODULE:-}"
TARGET_HOST="${EC2_HOST:-${EC2_IP:-}}"

if [[ "${DJANGO_SETTINGS_MODULE:-}" == *".settings."* ]]; then
    DERIVED_WSGI_APP_MODULE="${DJANGO_SETTINGS_MODULE%.*}.wsgi:application"
    if [ -z "$EFFECTIVE_WSGI_APP_MODULE" ] || [ "$EFFECTIVE_WSGI_APP_MODULE" = "config.wsgi:application" ]; then
        EFFECTIVE_WSGI_APP_MODULE="$DERIVED_WSGI_APP_MODULE"
    fi
fi

[ -n "${EFFECTIVE_WSGI_APP_MODULE:-}" ] || { echo "❌ WSGI_APP_MODULE missing and could not be derived from DJANGO_SETTINGS_MODULE"; exit 1; }
[ -n "${TARGET_HOST:-}" ] || { echo "❌ Set EC2_HOST or EC2_IP in deploy env file"; exit 1; }

KEY_PATH="${KEY_PATH/#\~/${HOME}}"
[ -f "$KEY_PATH" ] || { echo "❌ SSH key not found: $KEY_PATH"; exit 1; }

SSH="ssh -i $KEY_PATH -o StrictHostKeyChecking=accept-new $EC2_USER@$TARGET_HOST"
SCP="scp -i $KEY_PATH -o StrictHostKeyChecking=accept-new"
PYTHON_BIN_REMOTE="${PYTHON_BIN_REMOTE:-python3.11}"

log() { echo -e "[`date +%H:%M:%S`] $*"; }

MAX_RESUME_FILE_SIZE_MB="${MAX_RESUME_FILE_SIZE_MB:-10}"
NGINX_CLIENT_MAX_BODY_SIZE_MB="${NGINX_CLIENT_MAX_BODY_SIZE_MB:-12}"
if ! python3 -c "import sys; r=float('${MAX_RESUME_FILE_SIZE_MB}'); n=float('${NGINX_CLIENT_MAX_BODY_SIZE_MB}'); sys.exit(0 if n > r else 1)"; then
    echo "❌ NGINX_CLIENT_MAX_BODY_SIZE_MB (${NGINX_CLIENT_MAX_BODY_SIZE_MB}) must be greater than MAX_RESUME_FILE_SIZE_MB (${MAX_RESUME_FILE_SIZE_MB})"
    exit 1
fi

# GitHub: HTTPS may use GITHUB_TOKEN; SSH uses deploy key on EC2 (see deploy env file).
effective_git_remote_url() {
    : "${REPO_URL:?REPO_URL missing in deploy env file}"
    local url="$REPO_URL"
    local tok="${GITHUB_TOKEN:-${GIT_TOKEN:-}}"
    case "$url" in
        git@*|ssh://*)
            printf '%s' "$url"
            ;;
        https://github.com/*)
            if [ -n "$tok" ]; then
                printf 'https://x-access-token:%s@github.com/%s' "$tok" "${url#https://github.com/}"
            else
                printf '%s' "$url"
            fi
            ;;
        *)
            printf '%s' "$url"
            ;;
    esac
}

# For git@github.com:… remotes: trust GitHub host key (no TTY), optional deploy key upload.
uses_github_ssh_clone() {
    case "${REPO_URL:-}" in
        git@github.com:*) return 0 ;;
        ssh://git@github.com/*) return 0 ;;
        *) return 1 ;;
    esac
}

ensure_github_ssh_for_git() {
    uses_github_ssh_clone || return 0
    log "SSH clone: recording github.com SSH host key on server..."
    $SSH "mkdir -p ~/.ssh && chmod 700 ~/.ssh
        touch ~/.ssh/known_hosts && chmod 600 ~/.ssh/known_hosts
        ssh-keyscan -t ed25519,rsa github.com >> ~/.ssh/known_hosts 2>/dev/null || true
        chmod 600 ~/.ssh/known_hosts"
}

# Optional: GIT_DEPLOY_KEY_LOCAL in deploy env file = path to private key on THIS machine; copied to EC2.
install_github_deploy_key_from_local() {
    local key="${GIT_DEPLOY_KEY_LOCAL:-}"
    key="${key//[[:space:]]/}"
    [ -n "$key" ] || return 0
    key="${key/#\~/${HOME}}"
    [ -f "$key" ] || { echo "❌ GIT_DEPLOY_KEY_LOCAL not found: $key"; exit 1; }

    log "Uploading GitHub deploy private key to EC2 (read-only deploy key)..."
    $SSH "mkdir -p ~/.ssh && chmod 700 ~/.ssh"
    # shellcheck disable=SC2087
    $SCP "$key" "${EC2_USER}@${TARGET_HOST}:.ssh/git_deploy_lead_generation"
    $SSH bash -s <<'REMOTE_SSH_CONFIG'
set -euo pipefail
chmod 600 ~/.ssh/git_deploy_lead_generation
CONFIG="${HOME}/.ssh/config"
touch "${CONFIG}"
chmod 600 "${CONFIG}"
if ! grep -qF "git_deploy_lead_generation" "${CONFIG}" 2>/dev/null; then
    printf '\nHost github.com\n  HostName github.com\n  User git\n  IdentityFile ~/.ssh/git_deploy_lead_generation\n  IdentitiesOnly yes\n' >> "${CONFIG}"
fi
REMOTE_SSH_CONFIG
}

# =========================================
# Check remote command
# =========================================
remote_command_exists() {
    $SSH "command -v $1 >/dev/null 2>&1"
}

# =========================================
# Amazon Linux: detect yum/dnf, batch-install missing base packages
# (python3.11, git, curl, nginx, pip, venv) before clone / venv / deploy
# =========================================
ensure_remote_base_dependencies() {
    log "Checking base dependencies on server (Amazon Linux: yum or dnf, Python 3.11 required)..."

    # shellcheck disable=SC2087
    $SSH bash -s <<'REMOTE_BASE_DEPS'
set -euo pipefail

have_cmd() { command -v "$1" >/dev/null 2>&1; }
PYTHON_BIN="python3.11"

if have_cmd dnf; then
    REFRESH="sudo dnf makecache -y 2>/dev/null || true"
    INSTALL="sudo dnf install -y"
elif have_cmd yum; then
    REFRESH="sudo yum makecache fast -y 2>/dev/null || true"
    INSTALL="sudo yum install -y"
else
    echo "ERROR: Neither yum nor dnf found. Use Amazon Linux or RHEL-family AMI."
    exit 1
fi

missing=""

add_pkg() {
    for p in "$@"; do
        missing="${missing} ${p}"
    done
}

if ! have_cmd "${PYTHON_BIN}"; then
    add_pkg python3.11
fi

if ! have_cmd git; then
    add_pkg git
fi

if ! have_cmd curl; then
    add_pkg curl
fi

if ! have_cmd nginx; then
    add_pkg nginx
fi

# pip for Python 3.11
if ! "${PYTHON_BIN}" -m pip --version >/dev/null 2>&1; then
    add_pkg python3.11-pip
fi

# venv (minimal AMIs may lack the venv module)
if have_cmd "${PYTHON_BIN}" && ! "${PYTHON_BIN}" -c "import venv" 2>/dev/null; then
    add_pkg python3.11
fi

# de-dupe package list
missing=$(echo "${missing}" | xargs -n1 2>/dev/null | sort -u | xargs 2>/dev/null || true)

if [ -n "${missing:-}" ]; then
    echo "[remote] Installing missing packages: ${missing}"
    eval "${REFRESH}"
    eval "${INSTALL} ${missing}"
else
    echo "[remote] All base packages already present."
fi

# --- verify (fail deploy early with a clear message) ---
ok=1
for c in "${PYTHON_BIN}" git curl nginx; do
    if ! have_cmd "${c}"; then
        echo "[remote] ERROR: '${c}' still not available after install."
        ok=0
    fi
done
if ! "${PYTHON_BIN}" -m pip --version >/dev/null 2>&1; then
    echo "[remote] ERROR: pip for ${PYTHON_BIN} not available after install."
    ok=0
fi
if ! "${PYTHON_BIN}" -c "import venv" 2>/dev/null; then
    echo "[remote] ERROR: ${PYTHON_BIN} venv module not available after install."
    ok=0
fi
if [ "${ok}" -ne 1 ]; then
    exit 1
fi

echo "[remote] python: $("${PYTHON_BIN}" --version 2>&1)"
echo "[remote] git: $(git --version 2>&1)"
REMOTE_BASE_DEPS
}

# =========================================
# PostgreSQL server (Amazon Linux 2 extras or dnf on AL2023)
# =========================================
ensure_remote_postgresql_server() {
    if remote_command_exists psql && remote_command_exists postgresql-setup; then
        log "PostgreSQL client/server already on PATH"
        return 0
    fi
    log "Installing PostgreSQL server..."

    # shellcheck disable=SC2087
    $SSH bash -s <<'REMOTE_PG'
set -euo pipefail

if command -v amazon-linux-extras >/dev/null 2>&1; then
    # Amazon Linux 2
    sudo amazon-linux-extras enable postgresql14 2>/dev/null || sudo amazon-linux-extras install postgresql14 -y || true
    sudo yum clean metadata
    sudo yum install -y postgresql postgresql-server
elif command -v dnf >/dev/null 2>&1; then
    # Amazon Linux 2023 / Fedora-style (contrib provides pg_trgm for migrations)
    sudo dnf install -y postgresql15-server postgresql15 postgresql15-contrib 2>/dev/null || \
    sudo dnf install -y postgresql-server postgresql postgresql-contrib 2>/dev/null || \
    sudo dnf install -y postgresql-server postgresql
else
    sudo yum install -y postgresql postgresql-server
fi

command -v psql >/dev/null 2>&1 || { echo "[remote] ERROR: psql not found after PostgreSQL install"; exit 1; }
REMOTE_PG
}

# =========================================
# Health check
# =========================================
health_check() {
    url="$1"
    $SSH "for i in {1..15}; do
        if curl -s -f $url >/dev/null; then
            echo '✅ Health OK'
            exit 0
        fi
        echo '⏳ Waiting for app...'
        sleep 2
    done
    echo '❌ Health failed'
    sudo systemctl status $SERVICE_NAME --no-pager -l || true
    echo '-----'
    sudo journalctl -u $SERVICE_NAME -n 60 --no-pager || true
    exit 1"
}

# =========================================
# 1️⃣ Base dependencies (Amazon Linux: yum/dnf, single batch install)
# =========================================
ensure_remote_base_dependencies
ensure_remote_postgresql_server

# =========================================
# 2️⃣ Sync code
# =========================================
ensure_github_ssh_for_git
install_github_deploy_key_from_local

log "📁 Sync code"

GIT_REMOTE="$(effective_git_remote_url)"
if uses_github_ssh_clone; then
    if [ -z "${GIT_DEPLOY_KEY_LOCAL//[[:space:]]/}" ]; then
        log "SSH REPO_URL — ensure EC2 user has a GitHub deploy key (see GIT_DEPLOY_KEY_LOCAL in deploy env file)."
    fi
elif [[ "$REPO_URL" == https://github.com/* && -z "${GITHUB_TOKEN:-}" && -z "${GIT_TOKEN:-}" ]]; then
    log "⚠️  GitHub HTTPS without GITHUB_TOKEN — private repos will fail; use SSH REPO_URL + deploy key or set a PAT."
fi

q_git=$(printf '%q' "$GIT_REMOTE")
q_repo_dir=$(printf '%q' "$REMOTE_REPO_DIR")
q_backend_dir=$(printf '%q' "$REMOTE_BACKEND_DIR")
q_branch=$(printf '%q' "$BRANCH")
q_remote_env=$(printf '%q' "$REMOTE_ENV_FILE")
q_python_bin=$(printf '%q' "$PYTHON_BIN_REMOTE")
q_static_root=$(printf '%q' "$STATIC_ROOT")
q_media_root=$(printf '%q' "$MEDIA_ROOT")
q_django_settings=$(printf '%q' "$DJANGO_SETTINGS_MODULE")
SAFE_ALLOWED_HOSTS="localhost,127.0.0.1"
if [ -n "${TARGET_HOST:-}" ]; then
    SAFE_ALLOWED_HOSTS="$SAFE_ALLOWED_HOSTS,$TARGET_HOST"
fi
if [ -n "${NGINX_SERVER_NAME:-}" ] && [ "$NGINX_SERVER_NAME" != "_" ]; then
    SAFE_ALLOWED_HOSTS="$SAFE_ALLOWED_HOSTS,$NGINX_SERVER_NAME"
fi
q_safe_allowed_hosts=$(printf '%q' "$SAFE_ALLOWED_HOSTS")
HTTP_ONLY_DEPLOY="0"
if [ "${NGINX_SERVER_NAME:-_}" = "_" ] || [ "${NGINX_SERVER_NAME:-}" = "$TARGET_HOST" ]; then
    HTTP_ONLY_DEPLOY="1"
fi
q_http_only_deploy=$(printf '%q' "$HTTP_ONLY_DEPLOY")
DISPLAY_HOST="$TARGET_HOST"
if [ -n "${NGINX_SERVER_NAME:-}" ] && [ "$NGINX_SERVER_NAME" != "_" ]; then
    DISPLAY_HOST="$NGINX_SERVER_NAME"
fi

q_origin_ref=$(printf '%q' "origin/$BRANCH")

$SSH "export GIT_TERMINAL_PROMPT=0
set -e
if [ ! -d ${q_repo_dir}/.git ]; then
    git clone -b ${q_branch} ${q_git} ${q_repo_dir}
else
    cd ${q_repo_dir}
    git remote set-url origin ${q_git}
    git fetch origin ${q_branch}
    git checkout ${q_branch}
    if [ ${DEPLOY_GIT_RESET_HARD} -eq 1 ]; then
        git reset --hard ${q_origin_ref}
    else
        if ! git diff --quiet || ! git diff --cached --quiet; then
            echo 'ERROR: EC2 repo has local changes. Set DEPLOY_GIT_RESET_HARD=true in .env.prod or clean the tree.'
            exit 1
        fi
        git pull --ff-only origin ${q_branch}
    fi
fi"

# =========================================
# 3️⃣ Sync environment
# =========================================
log "🧾 Sync environment"
REMOTE_ENV_DIR="$(dirname "$REMOTE_ENV_FILE")"
$SSH "mkdir -p \"$REMOTE_REPO_DIR\" \"$REMOTE_BACKEND_DIR\" \"$REMOTE_ENV_DIR\""
$SCP "$ENV_FILE" "${EC2_USER}@${TARGET_HOST}:${REMOTE_ENV_FILE}"
$SSH "chmod 600 \"$REMOTE_ENV_FILE\""
$SSH "REMOTE_ENV_FILE=${q_remote_env} SAFE_ALLOWED_HOSTS=${q_safe_allowed_hosts} HTTP_ONLY_DEPLOY=${q_http_only_deploy} bash -s" <<'REMOTE_ENV_NORMALIZE'
set -euo pipefail
PUBLIC_IP=""
PUBLIC_HOSTNAME=""
TOKEN="$(curl -fsS -X PUT 'http://169.254.169.254/latest/api/token' -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null || true)"
if [ -n "$TOKEN" ]; then
    PUBLIC_IP="$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" 'http://169.254.169.254/latest/meta-data/public-ipv4' 2>/dev/null || true)"
    PUBLIC_HOSTNAME="$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" 'http://169.254.169.254/latest/meta-data/public-hostname' 2>/dev/null || true)"
else
    PUBLIC_IP="$(curl -fsS 'http://169.254.169.254/latest/meta-data/public-ipv4' 2>/dev/null || true)"
    PUBLIC_HOSTNAME="$(curl -fsS 'http://169.254.169.254/latest/meta-data/public-hostname' 2>/dev/null || true)"
fi
export PUBLIC_IP PUBLIC_HOSTNAME
python3 - <<'PY'
from pathlib import Path
import os

env_path = Path(os.environ["REMOTE_ENV_FILE"])
safe_hosts = os.environ["SAFE_ALLOWED_HOSTS"]
http_only = os.environ.get("HTTP_ONLY_DEPLOY") == "1"
public_ip = os.environ.get("PUBLIC_IP", "").strip()
public_hostname = os.environ.get("PUBLIC_HOSTNAME", "").strip()

lines = env_path.read_text().splitlines()
existing = ""
for line in lines:
    if line.startswith("ALLOWED_HOSTS="):
        existing = line.split("=", 1)[1]
        break

merged = []
seen = set()
for source in (existing, safe_hosts, public_ip, public_hostname):
    for item in source.split(","):
        host = item.strip()
        if host and host not in seen:
            seen.add(host)
            merged.append(host)

new_line = "ALLOWED_HOSTS=" + ",".join(merged)
for idx, line in enumerate(lines):
    if line.startswith("ALLOWED_HOSTS="):
        lines[idx] = new_line
        break
else:
    lines.append(new_line)

if http_only:
    overrides = {
        "SECURE_SSL_REDIRECT": "False",
        "SESSION_COOKIE_SECURE": "False",
        "CSRF_COOKIE_SECURE": "False",
        "SECURE_HSTS_SECONDS": "0",
        "SECURE_HSTS_INCLUDE_SUBDOMAINS": "False",
        "SECURE_HSTS_PRELOAD": "False",
    }
    for key, value in overrides.items():
        replacement = f"{key}={value}"
        for idx, line in enumerate(lines):
            if line.startswith(f"{key}="):
                lines[idx] = replacement
                break
        else:
            lines.append(replacement)

env_path.write_text("\n".join(lines) + "\n")
print(f"[remote] ALLOWED_HOSTS => {','.join(merged)}")
if http_only:
    print("[remote] HTTP-only deploy detected; disabled SSL-only Django settings")
PY
REMOTE_ENV_NORMALIZE

# =========================================
# 4️⃣ PostgreSQL FULL SETUP (SMART)
# =========================================
log "🗄️ PostgreSQL setup"

$SSH "REMOTE_ENV_FILE=${q_remote_env} bash -s" <<'REMOTE_DB'
set -euo pipefail
cd /tmp

set -a
source "$REMOTE_ENV_FILE"
set +a

DB_HOST_TRIMMED="${DATABASE_HOST:-}"
DB_PORT_VALUE="${DATABASE_PORT:-5432}"
DB_NAME_VALUE="${DATABASE_NAME:?DATABASE_NAME missing in env file}"
DB_USER_VALUE="${DATABASE_USER:?DATABASE_USER missing in env file}"
DB_PASS_VALUE="${DATABASE_PASSWORD:?DATABASE_PASSWORD missing in env file}"
DB_ADMIN_NAME="${DATABASE_ADMIN_DB:-postgres}"

update_remote_env_db_target() {
    local host_value="$1"
    local port_value="$2"

    if grep -q '^DATABASE_HOST=' "$REMOTE_ENV_FILE"; then
        sed -i "s|^DATABASE_HOST=.*$|DATABASE_HOST=${host_value}|" "$REMOTE_ENV_FILE"
    else
        printf '\nDATABASE_HOST=%s\n' "$host_value" >> "$REMOTE_ENV_FILE"
    fi

    if grep -q '^DATABASE_PORT=' "$REMOTE_ENV_FILE"; then
        sed -i "s|^DATABASE_PORT=.*$|DATABASE_PORT=${port_value}|" "$REMOTE_ENV_FILE"
    else
        printf 'DATABASE_PORT=%s\n' "$port_value" >> "$REMOTE_ENV_FILE"
    fi
}

bootstrap_local_postgres() {
    DB_HOST_TRIMMED="127.0.0.1"
    DB_PORT_VALUE="5432"

    update_remote_env_db_target "$DB_HOST_TRIMMED" "$DB_PORT_VALUE"
    export DATABASE_HOST="$DB_HOST_TRIMMED"
    export DATABASE_PORT="$DB_PORT_VALUE"

    psql_superuser() {
        sudo -u postgres psql -v ON_ERROR_STOP=1 "$@"
    }

    ensure_local_password_auth() {
        HBA_FILE=$(psql_superuser -tAc "SHOW hba_file" | tr -d '[:space:]')
        if [ -z "$HBA_FILE" ] || ! sudo test -f "$HBA_FILE"; then
            echo '⚠️ Could not locate pg_hba.conf; continuing without auth update'
            return 0
        fi

        sudo env HBA_FILE="$HBA_FILE" DB_USER_VALUE="$DB_USER_VALUE" python3 - <<'PY'
from pathlib import Path
import os

path = Path(os.environ["HBA_FILE"])
db_user = os.environ["DB_USER_VALUE"]
begin = "# BEGIN cursor managed auth"
end = "# END cursor managed auth"
block = "\n".join(
    [
        begin,
        f"local   all             {db_user}                                md5",
        f"host    all             {db_user}        127.0.0.1/32            md5",
        f"host    all             {db_user}        ::1/128                 md5",
        end,
        "",
    ]
)
content = path.read_text()
if begin in content and end in content:
    start = content.index(begin)
    finish = content.index(end, start) + len(end)
    content = content[:start] + content[finish:]
    content = content.lstrip("\n")
path.write_text(block + content)
PY

        sudo systemctl reload postgresql >/dev/null 2>&1 || sudo systemctl restart postgresql
    }

    DATA_DIR="/var/lib/pgsql/data"
    HAS_PG_VERSION="0"
    DATA_DIR_HAS_FILES="0"

    if sudo test -f "$DATA_DIR/PG_VERSION"; then
        HAS_PG_VERSION="1"
    fi

    if sudo bash -c "[ -d '$DATA_DIR' ] && [ -n \"\$(ls -A '$DATA_DIR' 2>/dev/null)\" ]"; then
        DATA_DIR_HAS_FILES="1"
    fi

    if [ "$HAS_PG_VERSION" != "1" ]; then
        echo '📦 Initializing local PostgreSQL data directory...'
        if [ "$DATA_DIR_HAS_FILES" = "1" ]; then
            echo '⚠️ PostgreSQL data directory already has files but no PG_VERSION; skipping initdb to avoid overwriting existing data'
        else
            sudo postgresql-setup --initdb --unit postgresql >/dev/null 2>&1 || sudo postgresql-setup initdb
        fi
    fi

    sudo systemctl enable postgresql
    if ! sudo systemctl start postgresql; then
        echo 'ERROR: Failed to start local PostgreSQL service on EC2.'
        sudo systemctl status postgresql --no-pager || true
        if [ "$HAS_PG_VERSION" != "1" ] && [ "$DATA_DIR_HAS_FILES" = "1" ]; then
            echo "ERROR: $DATA_DIR contains files but is not a complete PostgreSQL cluster (PG_VERSION missing)."
            echo 'Clean that directory or fix the existing PostgreSQL data, then rerun deploy.'
        fi
        exit 1
    fi

    USER_EXISTS=$(psql_superuser -tAc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER_VALUE}'" | tr -d '[:space:]')
    if [ "$USER_EXISTS" != "1" ]; then
        echo '👤 Creating local DB user'
        psql_superuser -c "CREATE ROLE \"${DB_USER_VALUE}\" LOGIN PASSWORD '${DB_PASS_VALUE}';"
    else
        echo '✅ Local DB user exists'
    fi

    echo '🔐 Syncing local DB user password'
    psql_superuser -c "ALTER ROLE \"${DB_USER_VALUE}\" WITH LOGIN PASSWORD '${DB_PASS_VALUE}';"

    DB_EXISTS=$(psql_superuser -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME_VALUE}'" | tr -d '[:space:]')
    if [ "$DB_EXISTS" != "1" ]; then
        echo '🗄️ Creating local database'
        psql_superuser -c "CREATE DATABASE \"${DB_NAME_VALUE}\" OWNER \"${DB_USER_VALUE}\";"
    else
        echo '✅ Local database exists'
    fi

    psql_superuser -d postgres -c "GRANT CONNECT ON DATABASE \"${DB_NAME_VALUE}\" TO \"${DB_USER_VALUE}\";" >/dev/null 2>&1 || true
    psql_superuser -d postgres -c "GRANT CONNECT ON DATABASE \"${DB_ADMIN_NAME}\" TO \"${DB_USER_VALUE}\";" >/dev/null 2>&1 || true
    ensure_local_password_auth

    # After local fallback, probe the actual app database rather than relying on access to the default admin DB.
    DB_ADMIN_NAME="$DB_NAME_VALUE"
}

psql_app_admin() {
    PGPASSWORD="${DB_PASS_VALUE}" \
    psql "host=${DB_HOST_TRIMMED:-127.0.0.1} port=${DB_PORT_VALUE} dbname=${DB_ADMIN_NAME} user=${DB_USER_VALUE} connect_timeout=5" \
        -v ON_ERROR_STOP=1 "$@"
}

psql_app_db() {
    PGPASSWORD="${DB_PASS_VALUE}" \
    psql "host=${DB_HOST_TRIMMED:-127.0.0.1} port=${DB_PORT_VALUE} dbname=${DB_NAME_VALUE} user=${DB_USER_VALUE} connect_timeout=5" \
        -v ON_ERROR_STOP=1 "$@"
}

install_pg_trgm_contrib_packages() {
    if [ -n "$DB_HOST_TRIMMED" ] && [ "$DB_HOST_TRIMMED" != "127.0.0.1" ] && [ "$DB_HOST_TRIMMED" != "localhost" ]; then
        return 0
    fi
    echo "📦 Ensuring PostgreSQL contrib packages (pg_trgm)..."
    if command -v dnf >/dev/null 2>&1; then
        sudo dnf install -y postgresql15-contrib 2>/dev/null || \
        sudo dnf install -y postgresql-contrib 2>/dev/null || true
    elif command -v yum >/dev/null 2>&1; then
        sudo yum install -y postgresql15-contrib 2>/dev/null || \
        sudo yum install -y postgresql-contrib 2>/dev/null || true
    fi
}

ensure_pg_trgm_extension() {
    echo "Ensuring pg_trgm extension in database '${DB_NAME_VALUE}'..."

    if sudo -u postgres psql -v ON_ERROR_STOP=0 -d "$DB_NAME_VALUE" -tAc \
        "SELECT 1 FROM pg_extension WHERE extname='pg_trgm'" 2>/dev/null | grep -q 1; then
        echo "✅ pg_trgm already enabled"
        return 0
    fi

    if sudo -u postgres psql -v ON_ERROR_STOP=0 -d "$DB_NAME_VALUE" \
        -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;" >/dev/null 2>&1; then
        echo "✅ pg_trgm extension ready"
        return 0
    fi

    if psql_app_db -c "CREATE EXTENSION IF NOT EXISTS pg_trgm;" >/dev/null 2>&1; then
        echo "✅ pg_trgm extension ready (app user)"
        return 0
    fi

    echo "ERROR: pg_trgm is not available in database '${DB_NAME_VALUE}'."
    echo "Local EC2: install contrib (e.g. sudo dnf install -y postgresql15-contrib), then rerun deploy."
    echo "External/RDS: enable pg_trgm in the managed database, then rerun deploy."
    exit 1
}

ensure_app_db_object_ownership() {
    # After pg_restore as postgres, tables stay owned by postgres while Django migrates as DATABASE_USER.
    if [ -n "$DB_HOST_TRIMMED" ] && [ "$DB_HOST_TRIMMED" != "127.0.0.1" ] && [ "$DB_HOST_TRIMMED" != "localhost" ]; then
        return 0
    fi
    if [ "$DB_USER_VALUE" = "postgres" ]; then
        return 0
    fi
    echo "Ensuring public schema objects in '${DB_NAME_VALUE}' are owned by '${DB_USER_VALUE}'..."
    sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB_NAME_VALUE" <<EOSQL
DO \$\$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO %I', r.tablename, '${DB_USER_VALUE}');
  END LOOP;
  FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO %I', r.sequence_name, '${DB_USER_VALUE}');
  END LOOP;
END \$\$;
EOSQL
    echo "✅ Public tables/sequences owned by ${DB_USER_VALUE}"
}

if [ -z "$DB_HOST_TRIMMED" ] || [ "$DB_HOST_TRIMMED" = "127.0.0.1" ] || [ "$DB_HOST_TRIMMED" = "localhost" ]; then
    bootstrap_local_postgres
else
    echo "🌐 External PostgreSQL configured: $DB_HOST_TRIMMED:$DB_PORT_VALUE"
fi

echo "Checking database connectivity before migrations..."
if ! psql_app_admin -tAc "SELECT 1" >/dev/null 2>&1; then
    if [ "$DB_HOST_TRIMMED" != "127.0.0.1" ] && [ "$DB_HOST_TRIMMED" != "localhost" ]; then
        echo "⚠️ External PostgreSQL is unreachable at ${DB_HOST_TRIMMED}:${DB_PORT_VALUE}."
        echo "Falling back to local PostgreSQL on EC2 with the same credentials from the env file..."
        bootstrap_local_postgres
    fi
fi

if ! psql_app_admin -tAc "SELECT 1" >/dev/null 2>&1; then
    echo "ERROR: Cannot connect to PostgreSQL at ${DB_HOST_TRIMMED:-127.0.0.1}:${DB_PORT_VALUE} using DATABASE_USER from env file."
    echo "Check host, port, user/password, database firewall/security group, or local PostgreSQL service health."
    exit 1
fi
echo "✅ Database server reachable at ${DB_HOST_TRIMMED}:${DB_PORT_VALUE}"

DB_EXISTS_WITH_APP_USER=$(psql_app_admin -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME_VALUE}'" | tr -d '[:space:]')
if [ "$DB_EXISTS_WITH_APP_USER" != "1" ]; then
    echo "🗄️ Database '${DB_NAME_VALUE}' not found. Attempting to create it with DATABASE_USER from env file..."
    if psql_app_admin -c "CREATE DATABASE \"${DB_NAME_VALUE}\" OWNER \"${DB_USER_VALUE}\";" >/dev/null 2>&1; then
        echo "✅ Database '${DB_NAME_VALUE}' created"
    else
        echo "ERROR: Database '${DB_NAME_VALUE}' does not exist and could not be created with DATABASE_USER='${DB_USER_VALUE}'."
        echo "Grant CREATEDB privilege to that user or create the database manually, then rerun deploy."
        exit 1
    fi
else
    echo "✅ Database '${DB_NAME_VALUE}' exists"
fi

install_pg_trgm_contrib_packages
ensure_pg_trgm_extension
ensure_app_db_object_ownership
REMOTE_DB

# =========================================
# 5️⃣ Python env
# =========================================
log "🐍 Python setup"

$SSH "REMOTE_ENV_FILE=${q_remote_env} PYTHON_BIN_REMOTE=${q_python_bin} STATIC_ROOT=${q_static_root} MEDIA_ROOT=${q_media_root} REMOTE_BACKEND_DIR=${q_backend_dir} DJANGO_SETTINGS_MODULE=${q_django_settings} bash -s" <<'REMOTE_PYTHON'
set -euo pipefail
cd "$REMOTE_BACKEND_DIR"

if ! command -v "$PYTHON_BIN_REMOTE" >/dev/null 2>&1; then
    echo "ERROR: $PYTHON_BIN_REMOTE is required but not installed on the server."
    exit 1
fi

# Recreate the venv if it was built with a different interpreter
if [ -x .venv/bin/python ]; then
    CURRENT_VENV_PY="$(.venv/bin/python -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || true)"
    TARGET_PY="$("$PYTHON_BIN_REMOTE" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
    if [ "$CURRENT_VENV_PY" != "$TARGET_PY" ]; then
        echo "Recreating .venv: found Python $CURRENT_VENV_PY, need $TARGET_PY"
        rm -rf .venv
    fi
fi

if [ ! -d .venv ]; then
    "$PYTHON_BIN_REMOTE" -m venv .venv
fi

source .venv/bin/activate
set -a
source "$REMOTE_ENV_FILE"
set +a
export DJANGO_SETTINGS_MODULE="$DJANGO_SETTINGS_MODULE"
export DJANGO_ENV_FILE="$REMOTE_ENV_FILE"
python --version
pip install --upgrade pip wheel
pip install -r requirements/prod.txt
mkdir -p "$STATIC_ROOT" "$MEDIA_ROOT" "$REMOTE_BACKEND_DIR/static"
REMOTE_PYTHON

# =========================================
# 6️⃣ Django migrate
# =========================================
log "🛠️ Django setup"

$SSH "REMOTE_ENV_FILE=${q_remote_env} REMOTE_BACKEND_DIR=${q_backend_dir} DJANGO_SETTINGS_MODULE=${q_django_settings} bash -s" <<'REMOTE_DJANGO'
set -euo pipefail
cd "$REMOTE_BACKEND_DIR"
source .venv/bin/activate
set -a
source "$REMOTE_ENV_FILE"
set +a
export DJANGO_SETTINGS_MODULE="$DJANGO_SETTINGS_MODULE"
export DJANGO_ENV_FILE="$REMOTE_ENV_FILE"
python - <<'PY'
import os
import socket
import sys

host = os.environ.get("DATABASE_HOST", "127.0.0.1")
port = int(os.environ.get("DATABASE_PORT", "5432"))
timeout = 5

try:
    with socket.create_connection((host, port), timeout=timeout):
        print(f"Database reachable at {host}:{port}")
except OSError as exc:
    print(f"ERROR: Cannot reach database at {host}:{port}: {exc}", file=sys.stderr)
    sys.exit(1)
PY
python manage.py migrate --noinput
python manage.py collectstatic --noinput
python manage.py check
REMOTE_DJANGO

# =========================================
# 7️⃣ Gunicorn (Zero downtime)
# =========================================
log "🚀 Gunicorn setup"

$SSH "sudo tee /etc/systemd/system/$SERVICE_NAME.service >/dev/null <<EOF
[Unit]
Description=Gunicorn
After=network.target

[Service]
User=$EC2_USER
WorkingDirectory=$REMOTE_BACKEND_DIR
Environment=DJANGO_SETTINGS_MODULE=$DJANGO_SETTINGS_MODULE
Environment=DJANGO_ENV_FILE=$REMOTE_ENV_FILE
EnvironmentFile=$REMOTE_ENV_FILE
ExecStart=$REMOTE_BACKEND_DIR/.venv/bin/gunicorn $EFFECTIVE_WSGI_APP_MODULE --bind $GUNICORN_BIND
Restart=always

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload

if sudo systemctl is-active --quiet $SERVICE_NAME; then
    sudo systemctl reload $SERVICE_NAME || sudo systemctl restart $SERVICE_NAME
else
    sudo systemctl enable $SERVICE_NAME
    sudo systemctl start $SERVICE_NAME
fi
"

# =========================================
# 7b. Daphne (WebSockets / ASGI)
# =========================================
DAPHNE_SERVICE_NAME="${DAPHNE_SERVICE_NAME:-lead_generation-daphne}"
DAPHNE_PORT="${DAPHNE_PORT:-8001}"
DAPHNE_BIND="${DAPHNE_BIND:-127.0.0.1:$DAPHNE_PORT}"

log "🔌 Daphne ASGI setup (WebSockets on $DAPHNE_BIND)"

$SSH "sudo tee /etc/systemd/system/$DAPHNE_SERVICE_NAME.service >/dev/null <<EOF
[Unit]
Description=Daphne ASGI server for Lead Generation WebSockets
After=network.target redis-server.service
Requires=redis-server.service

[Service]
Type=simple
User=$EC2_USER
WorkingDirectory=$REMOTE_BACKEND_DIR
Environment=DJANGO_SETTINGS_MODULE=$DJANGO_SETTINGS_MODULE
Environment=DJANGO_ENV_FILE=$REMOTE_ENV_FILE
EnvironmentFile=$REMOTE_ENV_FILE
ExecStart=$REMOTE_BACKEND_DIR/.venv/bin/daphne -b 127.0.0.1 -p $DAPHNE_PORT --proxy-headers config.settings.asgi:application
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload

if sudo systemctl is-active --quiet $DAPHNE_SERVICE_NAME; then
    sudo systemctl restart $DAPHNE_SERVICE_NAME
else
    sudo systemctl enable $DAPHNE_SERVICE_NAME
    sudo systemctl start $DAPHNE_SERVICE_NAME
fi
"

CELERY_SERVICE_NAME="${CELERY_SERVICE_NAME:-lead_generation-celery}"
log "🔄 Celery worker restart"
$SSH "sudo systemctl restart $CELERY_SERVICE_NAME 2>/dev/null || sudo systemctl restart lead_generation-celery 2>/dev/null || true"

# =========================================
# 8️⃣ Nginx
# =========================================
log "🌐 Nginx setup"
log "Upload limits: MAX_RESUME_FILE_SIZE_MB=${MAX_RESUME_FILE_SIZE_MB}, NGINX_CLIENT_MAX_BODY_SIZE_MB=${NGINX_CLIENT_MAX_BODY_SIZE_MB}"

# Nginx must traverse /home/<user>/data/... for static/media outside the repo tree.
DATA_PARENT_DIR="$(dirname "$STATIC_ROOT")"
$SSH "sudo chmod 711 \"/home/$EC2_USER\" && sudo mkdir -p \"$STATIC_ROOT\" \"$MEDIA_ROOT\" && sudo chmod 755 \"$DATA_PARENT_DIR\" \"$STATIC_ROOT\" \"$MEDIA_ROOT\""

$SSH "sudo tee /etc/nginx/conf.d/$NGINX_SITE_NAME.conf >/dev/null <<EOF
server {
    listen 80;
    server_name $NGINX_SERVER_NAME;
    # From .env: NGINX_CLIENT_MAX_BODY_SIZE_MB (must be > MAX_RESUME_FILE_SIZE_MB)
    client_max_body_size ${NGINX_CLIENT_MAX_BODY_SIZE_MB}m;

    location /static/ {
        alias $STATIC_ROOT/;
    }

    location /media/ {
        alias $MEDIA_ROOT/;
    }

    location / {
        client_max_body_size ${NGINX_CLIENT_MAX_BODY_SIZE_MB}m;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_pass http://127.0.0.1:$BACKEND_PORT;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }
}
EOF

sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
"

# =========================================
# 9️⃣ Health check
# =========================================
log "🩺 Health check"
health_check "$HEALTHCHECK_URL"

log "✅ Deploy Done Successfully!"
echo "Open in browser:"
echo "  Docs:   http://$DISPLAY_HOST/docs/"
echo "  Health: http://$DISPLAY_HOST/health/"
echo "  Admin:  http://$DISPLAY_HOST/admin/"
echo "  ReDoc:  http://$DISPLAY_HOST/redocs/"