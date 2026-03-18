#!/usr/bin/env bash
# ==============================================================
# deploy_ec2.sh — Deploy Lead Generation CRM on EC2
#
# Run this script ON the EC2 instance (after git pull).
#
# Usage:
#   ./scripts/deploy_ec2.sh              # full deploy
#   ./scripts/deploy_ec2.sh --build-only # build image only
#   ./scripts/deploy_ec2.sh --restart    # restart without rebuild
#   ./scripts/deploy_ec2.sh --down       # stop everything
#   ./scripts/deploy_ec2.sh --logs       # tail all logs
#   ./scripts/deploy_ec2.sh --status     # show service status
# ==============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[DEPLOY $(date +%H:%M:%S)] $*${NC}"; }
log_warn()  { echo -e "${YELLOW}[DEPLOY $(date +%H:%M:%S)] $*${NC}"; }
log_error() { echo -e "${RED}[DEPLOY $(date +%H:%M:%S)] $*${NC}" >&2; }

cd "${PROJECT_DIR}"

# ── Pre-flight checks ────────────────────────────────────────
preflight() {
    local failed=0

    if ! command -v docker &>/dev/null; then
        log_error "Docker is not installed."
        failed=1
    fi

    if ! docker info &>/dev/null 2>&1; then
        log_error "Docker daemon is not running."
        failed=1
    fi

    if [ ! -f .env.prod ]; then
        log_error ".env.prod not found. Create it from .env.prod template."
        failed=1
    fi

    if [ "$failed" -eq 1 ]; then exit 1; fi
}

# ── Detect compose command ────────────────────────────────────
COMPOSE_CMD="docker compose"
if ! docker compose version &>/dev/null 2>&1; then
    if command -v docker-compose &>/dev/null; then
        COMPOSE_CMD="docker-compose"
    else
        log_error "Docker Compose is not installed."
        exit 1
    fi
fi

# ── Short commands (no preflight needed for some) ─────────────
ACTION="${1:-deploy}"

case "$ACTION" in
    --build-only)
        preflight
        log_info "Building images (no cache)..."
        $COMPOSE_CMD build --no-cache
        log_info "Build complete."
        exit 0
        ;;
    --restart)
        $COMPOSE_CMD restart
        log_info "Services restarted."
        exit 0
        ;;
    --down)
        $COMPOSE_CMD down --remove-orphans
        log_info "All services stopped."
        exit 0
        ;;
    --logs)
        $COMPOSE_CMD logs -f --tail=100
        exit 0
        ;;
    --status)
        $COMPOSE_CMD ps
        exit 0
        ;;
esac

# ── Full deploy ───────────────────────────────────────────────
preflight

echo ""
echo -e "${CYAN}============================================${NC}"
echo -e "${CYAN}  Lead Generation CRM — EC2 Production     ${NC}"
echo -e "${CYAN}============================================${NC}"
echo ""

# Step 1: Build
log_info "Step 1/5 — Building Docker image..."
$COMPOSE_CMD build

# Step 2: Start infrastructure (DB + Redis)
log_info "Step 2/5 — Starting database & Redis..."
$COMPOSE_CMD up -d db redis
log_info "Waiting for health checks..."
sleep 5

# Step 3: Run migrations (one-off container that exits after)
log_info "Step 3/5 — Running database migrations..."
$COMPOSE_CMD run --rm -e ENTRYPOINT_MODE=migrate web

# Step 4: Collect static files (one-off container that exits after)
log_info "Step 4/5 — Collecting static files..."
$COMPOSE_CMD run --rm -e ENTRYPOINT_MODE=collectstatic web

# Step 5: Start web + nginx
log_info "Step 5/5 — Starting web server & Nginx..."
$COMPOSE_CMD up -d web nginx

# ── Health check ──────────────────────────────────────────────
log_info "Running health checks..."
sleep 5

MAX_RETRIES=15
RETRY_COUNT=0

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://localhost/health/ 2>/dev/null || echo "000")

    if [ "$HTTP_CODE" = "200" ]; then
        log_info "Health check passed (HTTP $HTTP_CODE)"
        break
    fi

    RETRY_COUNT=$((RETRY_COUNT + 1))
    log_warn "  Attempt $RETRY_COUNT/$MAX_RETRIES — HTTP $HTTP_CODE — retrying in 5s..."
    sleep 5
done

if [ $RETRY_COUNT -eq $MAX_RETRIES ]; then
    log_error "Health check failed after $MAX_RETRIES attempts!"
    log_error "Debug with: $COMPOSE_CMD logs web --tail=50"
    exit 1
fi

# ── Summary ───────────────────────────────────────────────────
echo ""
log_info "Deployment successful!"
echo ""
$COMPOSE_CMD ps
echo ""
echo -e "${CYAN}Commands:${NC}"
echo -e "  ${YELLOW}./scripts/deploy_ec2.sh --logs${NC}      Tail logs"
echo -e "  ${YELLOW}./scripts/deploy_ec2.sh --status${NC}    Service status"
echo -e "  ${YELLOW}./scripts/deploy_ec2.sh --restart${NC}   Restart services"
echo -e "  ${YELLOW}./scripts/deploy_ec2.sh --down${NC}     Stop everything"
echo -e "  ${YELLOW}./scripts/backup-db.sh${NC}              Backup database"
echo ""
