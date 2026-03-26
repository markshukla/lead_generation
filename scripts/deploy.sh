#!/usr/bin/env bash
set -euo pipefail

# =========================================
# Load .env.prod (backend project root)
# =========================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$(cd "${SCRIPT_DIR}/.." && pwd)/.env.prod"
[ -f "$ENV_FILE" ] || { echo "❌ $ENV_FILE not found"; exit 1; }

set -a
source "$ENV_FILE"
set +a

KEY_PATH="${KEY_PATH/#\~/${HOME}}"
[ -f "$KEY_PATH" ] || { echo "❌ SSH key not found: $KEY_PATH"; exit 1; }

SSH="ssh -i $KEY_PATH -o StrictHostKeyChecking=accept-new $EC2_USER@$EC2_IP"
SCP="scp -i $KEY_PATH -o StrictHostKeyChecking=accept-new"
PYTHON_BIN_REMOTE="${PYTHON_BIN_REMOTE:-python3.11}"

log() { echo -e "[`date +%H:%M:%S`] $*"; }

# GitHub: HTTPS may use GITHUB_TOKEN; SSH uses deploy key on EC2 (see .env.prod).
effective_git_remote_url() {
    : "${REPO_URL:?REPO_URL missing in .env.prod}"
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

# Optional: GIT_DEPLOY_KEY_LOCAL in .env.prod = path to private key on THIS machine; copied to EC2.
install_github_deploy_key_from_local() {
    local key="${GIT_DEPLOY_KEY_LOCAL:-}"
    key="${key//[[:space:]]/}"
    [ -n "$key" ] || return 0
    key="${key/#\~/${HOME}}"
    [ -f "$key" ] || { echo "❌ GIT_DEPLOY_KEY_LOCAL not found: $key"; exit 1; }

    log "Uploading GitHub deploy private key to EC2 (read-only deploy key)..."
    $SSH "mkdir -p ~/.ssh && chmod 700 ~/.ssh"
    # shellcheck disable=SC2087
    $SCP "$key" "${EC2_USER}@${EC2_IP}:.ssh/git_deploy_lead_generation"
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
    if remote_command_exists psql; then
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
    # Amazon Linux 2023 / Fedora-style
    sudo dnf install -y postgresql15-server postgresql15 2>/dev/null || \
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
        log "SSH REPO_URL — ensure EC2 user has a GitHub deploy key (see GIT_DEPLOY_KEY_LOCAL in .env.prod)."
    fi
elif [[ "$REPO_URL" == https://github.com/* && -z "${GITHUB_TOKEN:-}" && -z "${GIT_TOKEN:-}" ]]; then
    log "⚠️  GitHub HTTPS without GITHUB_TOKEN — private repos will fail; use SSH REPO_URL + deploy key or set a PAT."
fi

q_git=$(printf '%q' "$GIT_REMOTE")
q_dir=$(printf '%q' "$REMOTE_APP_DIR")
q_branch=$(printf '%q' "$BRANCH")

$SSH "export GIT_TERMINAL_PROMPT=0
set -e
if [ ! -d ${q_dir}/.git ]; then
    git clone -b ${q_branch} ${q_git} ${q_dir}
else
    cd ${q_dir}
    git remote set-url origin ${q_git}
    git fetch origin ${q_branch}
    git checkout ${q_branch}
    git pull --ff-only origin ${q_branch}
fi"

# =========================================
# 3️⃣ PostgreSQL FULL SETUP (SMART)
# =========================================
log "🗄️ PostgreSQL setup"

$SSH "
# initdb check
if [ ! -d /var/lib/pgsql/data ]; then
    echo '📦 Initializing DB...'
    sudo postgresql-setup initdb
fi

# start service
sudo systemctl enable postgresql
sudo systemctl start postgresql

# create user if not exists
USER_EXISTS=\$(sudo -u postgres psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='$DATABASE_USER'\")
if [ \"\$USER_EXISTS\" != \"1\" ]; then
    echo '👤 Creating DB user'
    sudo -u postgres psql -c \"CREATE ROLE $DATABASE_USER LOGIN PASSWORD '$DATABASE_PASSWORD';\"
else
    echo '✅ User exists'
fi

# create DB if not exists
DB_EXISTS=\$(sudo -u postgres psql -tAc \"SELECT 1 FROM pg_database WHERE datname='$DATABASE_NAME'\")
if [ \"\$DB_EXISTS\" != \"1\" ]; then
    echo '🗄️ Creating database'
    sudo -u postgres psql -c \"CREATE DATABASE $DATABASE_NAME OWNER $DATABASE_USER;\"
else
    echo '✅ Database exists'
fi
"

# =========================================
# 4️⃣ Python env
# =========================================
log "🐍 Python setup"

$SSH bash -s <<REMOTE_PYTHON
set -euo pipefail
cd "$REMOTE_APP_DIR"

if ! command -v "$PYTHON_BIN_REMOTE" >/dev/null 2>&1; then
    echo "ERROR: $PYTHON_BIN_REMOTE is required but not installed on the server."
    exit 1
fi

if [ ! -d .venv ]; then
    "$PYTHON_BIN_REMOTE" -m venv .venv
fi

source .venv/bin/activate
python --version
pip install --upgrade pip wheel
pip install -r requirements/prod.txt
mkdir -p "$STATIC_ROOT" "$MEDIA_ROOT"
REMOTE_PYTHON

# =========================================
# 5️⃣ Django migrate
# =========================================
log "🛠️ Django setup"

$SSH bash -s <<REMOTE_DJANGO
set -euo pipefail
cd "$REMOTE_APP_DIR"
source .venv/bin/activate
python manage.py migrate --noinput
python manage.py collectstatic --noinput
python manage.py check
REMOTE_DJANGO

# =========================================
# 6️⃣ Gunicorn (Zero downtime)
# =========================================
log "🚀 Gunicorn setup"

$SSH "sudo tee /etc/systemd/system/$SERVICE_NAME.service >/dev/null <<EOF
[Unit]
Description=Gunicorn
After=network.target

[Service]
User=$EC2_USER
WorkingDirectory=$REMOTE_APP_DIR
ExecStart=$REMOTE_APP_DIR/.venv/bin/gunicorn $WSGI_APP_MODULE --bind $GUNICORN_BIND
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
# 7️⃣ Nginx
# =========================================
log "🌐 Nginx setup"

$SSH "sudo tee /etc/nginx/conf.d/$NGINX_SITE_NAME.conf >/dev/null <<EOF
server {
    listen 80;
    server_name $NGINX_SERVER_NAME;

    location / {
        proxy_pass http://127.0.0.1:$BACKEND_PORT;
    }
}
EOF

sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
"

# =========================================
# 8️⃣ Health check
# =========================================
log "🩺 Health check"
health_check "$HEALTHCHECK_URL"

log "✅ Deploy Done Successfully!"