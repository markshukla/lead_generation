#!/usr/bin/env bash
set -euo pipefail

# =========================================
# Load shared deploy env file (monorepo backend folder)
# =========================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${DEPLOY_ENV_FILE:-$(cd "${SCRIPT_DIR}/../../backend" && pwd)/.env.prod}"
[ -f "$ENV_FILE" ] || { echo "❌ $ENV_FILE not found"; exit 1; }

set -a
source "$ENV_FILE"
set +a

case "${DEPLOY_GIT_RESET_HARD:-true}" in
    false|False|FALSE|0|no|No|off) DEPLOY_GIT_RESET_HARD=0 ;;
    *) DEPLOY_GIT_RESET_HARD=1 ;;
esac

REMOTE_REPO_DIR="${REMOTE_REPO_DIR:-${REMOTE_APP_DIR:-}}"
[ -n "${REMOTE_REPO_DIR:-}" ] || { echo "❌ Set REMOTE_REPO_DIR (or legacy REMOTE_APP_DIR) in deploy env file"; exit 1; }

REMOTE_FRONTEND_DIR="${REMOTE_FRONTEND_DIR:-${REMOTE_REPO_DIR%/}/frontend}"
TARGET_HOST="${EC2_HOST:-${EC2_IP:-}}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_SERVICE_NAME="${FRONTEND_SERVICE_NAME:-lead_generation-frontend}"
FRONTEND_NGINX_SITE_NAME="${FRONTEND_NGINX_SITE_NAME:-${NGINX_SITE_NAME:-lead_generation}}"
FRONTEND_NGINX_SERVER_NAME="${FRONTEND_NGINX_SERVER_NAME:-${NGINX_SERVER_NAME:-_}}"
FRONTEND_ENV_FILE_LOCAL="${FRONTEND_ENV_FILE_LOCAL:-$(cd "${SCRIPT_DIR}/../../frontend" && pwd)/.env.production}"
REMOTE_FRONTEND_ENV_FILE="${REMOTE_FRONTEND_ENV_FILE:-$REMOTE_FRONTEND_DIR/.env.production}"
HEALTHCHECK_URL="${FRONTEND_HEALTHCHECK_URL:-http://127.0.0.1:${FRONTEND_PORT}/}"
DISPLAY_HOST="$TARGET_HOST"
if [ -n "${FRONTEND_NGINX_SERVER_NAME:-}" ] && [ "$FRONTEND_NGINX_SERVER_NAME" != "_" ]; then
    DISPLAY_HOST="$FRONTEND_NGINX_SERVER_NAME"
fi

[ -n "${REPO_URL:-}" ] || { echo "❌ REPO_URL missing in deploy env file"; exit 1; }
[ -n "${BRANCH:-}" ] || { echo "❌ BRANCH missing in deploy env file"; exit 1; }
[ -n "${TARGET_HOST:-}" ] || { echo "❌ Set EC2_HOST or EC2_IP in deploy env file"; exit 1; }

KEY_PATH="${KEY_PATH/#\~/${HOME}}"
[ -f "$KEY_PATH" ] || { echo "❌ SSH key not found: $KEY_PATH"; exit 1; }
[ -f "$FRONTEND_ENV_FILE_LOCAL" ] || { echo "❌ Frontend env file not found: $FRONTEND_ENV_FILE_LOCAL"; exit 1; }

SSH="ssh -i $KEY_PATH -o StrictHostKeyChecking=accept-new $EC2_USER@$TARGET_HOST"
SCP="scp -i $KEY_PATH -o StrictHostKeyChecking=accept-new"

log() { echo -e "[`date +%H:%M:%S`] $*"; }

MAX_RESUME_FILE_SIZE_MB="${MAX_RESUME_FILE_SIZE_MB:-10}"
NGINX_CLIENT_MAX_BODY_SIZE_MB="${NGINX_CLIENT_MAX_BODY_SIZE_MB:-12}"
if ! python3 -c "import sys; r=float('${MAX_RESUME_FILE_SIZE_MB}'); n=float('${NGINX_CLIENT_MAX_BODY_SIZE_MB}'); sys.exit(0 if n > r else 1)"; then
    echo "❌ NGINX_CLIENT_MAX_BODY_SIZE_MB (${NGINX_CLIENT_MAX_BODY_SIZE_MB}) must be greater than MAX_RESUME_FILE_SIZE_MB (${MAX_RESUME_FILE_SIZE_MB})"
    exit 1
fi

effective_git_remote_url() {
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

install_github_deploy_key_from_local() {
    local key="${GIT_DEPLOY_KEY_LOCAL:-}"
    key="${key//[[:space:]]/}"
    [ -n "$key" ] || return 0
    key="${key/#\~/${HOME}}"
    [ -f "$key" ] || { echo "❌ GIT_DEPLOY_KEY_LOCAL not found: $key"; exit 1; }

    log "Uploading GitHub deploy private key to EC2 (read-only deploy key)..."
    $SSH "mkdir -p ~/.ssh && chmod 700 ~/.ssh"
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

ensure_remote_base_dependencies() {
    log "Checking base dependencies on server (git, curl, nginx, node >= 18)..."

    $SSH bash -s <<'REMOTE_BASE_DEPS'
set -euo pipefail

have_cmd() { command -v "$1" >/dev/null 2>&1; }
node_major() {
    if ! have_cmd node; then
        echo 0
        return
    fi
    node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0
}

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

if ! have_cmd git; then
    add_pkg git
fi

if ! have_cmd curl; then
    add_pkg curl
fi

if ! have_cmd nginx; then
    add_pkg nginx
fi

missing=$(echo "${missing}" | xargs -n1 2>/dev/null | sort -u | xargs 2>/dev/null || true)
if [ -n "${missing:-}" ]; then
    echo "[remote] Installing missing packages: ${missing}"
    eval "${REFRESH}"
    eval "${INSTALL} ${missing}"
fi

if ! have_cmd node || [ "$(node_major)" -lt 18 ] || ! have_cmd npm; then
    echo "[remote] Installing Node.js 20..."
    curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
    eval "${INSTALL} nodejs"
fi

if ! have_cmd node || [ "$(node_major)" -lt 18 ]; then
    echo "[remote] ERROR: Node.js 18+ is required."
    exit 1
fi

if ! have_cmd npm; then
    echo "[remote] ERROR: npm not found after Node.js install."
    exit 1
fi

echo "[remote] node: $(node --version 2>&1)"
echo "[remote] npm: $(npm --version 2>&1)"
echo "[remote] git: $(git --version 2>&1)"
REMOTE_BASE_DEPS
}

health_check() {
    local url="$1"
    $SSH "for i in {1..20}; do
        if curl -s -f $url >/dev/null; then
            echo '✅ Frontend health OK'
            exit 0
        fi
        echo '⏳ Waiting for frontend...'
        sleep 2
    done
    echo '❌ Frontend health failed'
    sudo systemctl status $FRONTEND_SERVICE_NAME --no-pager -l || true
    echo '-----'
    sudo journalctl -u $FRONTEND_SERVICE_NAME -n 80 --no-pager || true
    exit 1"
}

# =========================================
# 1️⃣ Base dependencies
# =========================================
ensure_remote_base_dependencies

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
q_frontend_dir=$(printf '%q' "$REMOTE_FRONTEND_DIR")
q_branch=$(printf '%q' "$BRANCH")
q_remote_env=$(printf '%q' "$REMOTE_FRONTEND_ENV_FILE")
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
fi
mkdir -p ${q_frontend_dir}"

# =========================================
# 3️⃣ Sync frontend env
# =========================================
log "🧾 Sync frontend env"
$SCP "$FRONTEND_ENV_FILE_LOCAL" "${EC2_USER}@${TARGET_HOST}:${REMOTE_FRONTEND_ENV_FILE}"
$SSH "chmod 600 \"$REMOTE_FRONTEND_ENV_FILE\""

# =========================================
# 4️⃣ Node build
# =========================================
log "🟢 Frontend build"

$SSH "REMOTE_FRONTEND_DIR=${q_frontend_dir} REMOTE_FRONTEND_ENV_FILE=${q_remote_env} bash -s" <<'REMOTE_FRONTEND_BUILD'
set -euo pipefail
cd "$REMOTE_FRONTEND_DIR"
export NODE_ENV=production
export NPM_CONFIG_PRODUCTION=false
set -a
# shellcheck source=/dev/null
source "$REMOTE_FRONTEND_ENV_FILE"
set +a

ensure_build_swap() {
    if swapon --show 2>/dev/null | grep -q .; then
        return 0
    fi
    if [ -f /swapfile ]; then
        sudo swapon /swapfile 2>/dev/null && return 0
    fi
    echo "[remote] Adding 2G swap for npm build (avoids OOM on small instances)..."
    if sudo fallocate -l 2G /swapfile 2>/dev/null; then
        :
    else
        sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
    fi
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile >/dev/null
    sudo swapon /swapfile
}

ensure_build_swap
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}"

if [ -f package-lock.json ]; then
    npm ci --include=dev
else
    npm install --include=dev
fi

npm run build
REMOTE_FRONTEND_BUILD

# =========================================
# 5️⃣ Next.js systemd service
# =========================================
log "🚀 Frontend service setup"

$SSH "sudo tee /etc/systemd/system/$FRONTEND_SERVICE_NAME.service >/dev/null <<EOF
[Unit]
Description=Next.js frontend
After=network.target

[Service]
User=$EC2_USER
WorkingDirectory=$REMOTE_FRONTEND_DIR
Environment=NODE_ENV=production
Environment=PORT=$FRONTEND_PORT
EnvironmentFile=$REMOTE_FRONTEND_ENV_FILE
ExecStart=/bin/bash -lc 'npm run start -- --hostname 127.0.0.1 --port $FRONTEND_PORT'
Restart=always

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload

if sudo systemctl is-active --quiet $FRONTEND_SERVICE_NAME; then
    sudo systemctl restart $FRONTEND_SERVICE_NAME
else
    sudo systemctl enable $FRONTEND_SERVICE_NAME
    sudo systemctl start $FRONTEND_SERVICE_NAME
fi
"

# =========================================
# 6️⃣ Shared Nginx routing
# =========================================
log "🌐 Nginx setup"
log "Upload limits: MAX_RESUME_FILE_SIZE_MB=${MAX_RESUME_FILE_SIZE_MB}, NGINX_CLIENT_MAX_BODY_SIZE_MB=${NGINX_CLIENT_MAX_BODY_SIZE_MB}"

# Nginx needs execute permission on the parent home directory to traverse
# into STATIC_ROOT and MEDIA_ROOT when the app lives under /home/<user>.
$SSH "sudo chmod 711 \"/home/$EC2_USER\""

$SSH "sudo tee /etc/nginx/conf.d/$FRONTEND_NGINX_SITE_NAME.conf >/dev/null <<EOF
server {
    listen 80;
    server_name $FRONTEND_NGINX_SERVER_NAME;
    # From .env: NGINX_CLIENT_MAX_BODY_SIZE_MB (must be > MAX_RESUME_FILE_SIZE_MB)
    client_max_body_size ${NGINX_CLIENT_MAX_BODY_SIZE_MB}m;

    location /static/ {
        alias $STATIC_ROOT/;
    }

    location /media/ {
        alias $MEDIA_ROOT/;
    }

    # Frontend pages under /jobs and /candidates conflict with backend API roots.
    # Route backend APIs through their nested prefixes and let page URLs hit Next.js.
    location ^~ /jobs/job-descriptions/ {
        proxy_pass http://127.0.0.1:$BACKEND_PORT;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location ^~ /candidates/candidates/ {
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

    # Bench Pool API only — UI page /benchpool stays on Next.js (location / below).
    location ^~ /benchpool/candidates/ {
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

    location = /benchpool {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /benchpool/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /jobs {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /jobs/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location ^~ /jobs/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /candidates {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /candidates/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location ^~ /candidates/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /leads {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /interviews {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location = /interviews/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location ^~ /interviews/ {
        proxy_pass http://127.0.0.1:$BACKEND_PORT;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location ~ ^/(admin|schema|docs|redocs|auth|health|config|leads|emails|notes|event-calendar|notifications|companies|master)(/|$) {
        proxy_pass http://127.0.0.1:$BACKEND_PORT;
        proxy_set_header Host \\\$host;
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
        proxy_redirect off;
    }

    location /_next/ {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header X-Real-IP \\\$remote_addr;
        proxy_set_header X-Forwarded-For \\\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\\$scheme;
    }

    location / {
        proxy_pass http://127.0.0.1:$FRONTEND_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \\\$host;
        proxy_set_header Upgrade \\\$http_upgrade;
        proxy_set_header Connection 'upgrade';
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
# 7️⃣ Health check
# =========================================
log "🩺 Frontend health check"
health_check "$HEALTHCHECK_URL"

log "✅ Frontend deploy done successfully!"
echo "Internal health check: $HEALTHCHECK_URL"
echo "Open in browser:"
echo "  Frontend: http://$DISPLAY_HOST/"
