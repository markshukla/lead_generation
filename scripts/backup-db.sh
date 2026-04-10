#!/usr/bin/env bash
# ==============================================================
# backup-db.sh — Backup / restore PostgreSQL from Docker
#
# Usage:
#   ./scripts/backup-db.sh                       # backup to ./backups/
#   ./scripts/backup-db.sh --dir /custom/path    # backup to custom dir
#   ./scripts/backup-db.sh --restore latest      # restore latest backup
#   ./scripts/backup-db.sh --restore FILE.sql.gz # restore specific file
#   ./scripts/backup-db.sh --list                # list available backups
# ==============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info()  { echo -e "${GREEN}[BACKUP $(date +%H:%M:%S)] $*${NC}"; }
log_error() { echo -e "${RED}[BACKUP $(date +%H:%M:%S)] $*${NC}" >&2; }

cd "${PROJECT_DIR}"

# ── Load env vars ────────────────────────────────────────────
if [ -f .env.prod ]; then
    set -a
    # shellcheck disable=SC1091
    source .env.prod
    set +a
fi

DB_NAME="${DATABASE_NAME:-lead_generation}"
DB_USER="${DATABASE_USER:-lead_admin}"
KEEP_COUNT="${BACKUP_KEEP_COUNT:-7}"

COMPOSE_CMD="docker compose"
if ! docker compose version &>/dev/null 2>&1; then
    COMPOSE_CMD="docker-compose"
fi

# ── Parse arguments ──────────────────────────────────────────
MODE="backup"
BACKUP_DIR="${PROJECT_DIR}/backups"
RESTORE_TARGET=""

while [ $# -gt 0 ]; do
    case "$1" in
        --restore)
            MODE="restore"
            RESTORE_TARGET="${2:-latest}"
            shift 2
            ;;
        --dir)
            BACKUP_DIR="${2:?--dir requires a path}"
            shift 2
            ;;
        --list)
            MODE="list"
            shift
            ;;
        --help|-h)
            head -12 "$0" | tail -9
            exit 0
            ;;
        *)
            log_error "Unknown argument: $1"
            exit 1
            ;;
    esac
done

# ── List mode ────────────────────────────────────────────────
if [ "$MODE" = "list" ]; then
    echo -e "${CYAN}Available backups in ${BACKUP_DIR}:${NC}"
    if ls "${BACKUP_DIR}"/*.sql.gz 1>/dev/null 2>&1; then
        ls -lhtr "${BACKUP_DIR}"/*.sql.gz
    else
        echo "  (none)"
    fi
    exit 0
fi

# ── Restore mode ─────────────────────────────────────────────
if [ "$MODE" = "restore" ]; then
    if [ "$RESTORE_TARGET" = "latest" ]; then
        RESTORE_FILE=$(ls -t "${BACKUP_DIR}"/*.sql.gz 2>/dev/null | head -1)
        if [ -z "${RESTORE_FILE:-}" ]; then
            log_error "No backup files found in ${BACKUP_DIR}"
            exit 1
        fi
    else
        RESTORE_FILE="$RESTORE_TARGET"
    fi

    if [ ! -f "$RESTORE_FILE" ]; then
        log_error "Backup file not found: $RESTORE_FILE"
        exit 1
    fi

    echo -e "${YELLOW}WARNING: This will overwrite the current '${DB_NAME}' database!${NC}"
    echo -e "${YELLOW}File: ${RESTORE_FILE}${NC}"
    read -rp "Type 'yes' to confirm: " CONFIRM
    if [ "$CONFIRM" != "yes" ]; then
        echo "Aborted."
        exit 0
    fi

    log_info "Restoring from: $RESTORE_FILE"
    gunzip -c "$RESTORE_FILE" | $COMPOSE_CMD exec -T db psql -U "$DB_USER" -d "$DB_NAME" --quiet
    log_info "Restore complete."
    exit 0
fi

# ── Backup mode ──────────────────────────────────────────────
mkdir -p "$BACKUP_DIR"

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

log_info "Database: $DB_NAME"
log_info "Destination: $BACKUP_FILE"

$COMPOSE_CMD exec -T db pg_dump \
    -U "$DB_USER" \
    -d "$DB_NAME" \
    --clean \
    --if-exists \
    --no-owner \
    | gzip > "$BACKUP_FILE"

if [ ! -s "$BACKUP_FILE" ]; then
    log_error "Backup file is empty — pg_dump may have failed."
    rm -f "$BACKUP_FILE"
    exit 1
fi

FILE_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)

# Generate SHA256 checksum for verification
sha256sum "$BACKUP_FILE" > "${BACKUP_FILE}.sha256"

log_info "Backup complete: $BACKUP_FILE ($FILE_SIZE)"
log_info "Checksum: ${BACKUP_FILE}.sha256"

# ── Cleanup old backups (keep last N) ─────────────────────────
BACKUP_COUNT=$(find "${BACKUP_DIR}" -name "*.sql.gz" -type f | wc -l)
if [ "$BACKUP_COUNT" -gt "$KEEP_COUNT" ]; then
    REMOVE_COUNT=$((BACKUP_COUNT - KEEP_COUNT))
    log_info "Removing ${REMOVE_COUNT} old backup(s) (keeping ${KEEP_COUNT})..."
    find "${BACKUP_DIR}" -name "*.sql.gz" -type f -printf '%T@ %p\n' \
        | sort -n \
        | head -n "$REMOVE_COUNT" \
        | awk '{print $2}' \
        | while read -r f; do
            rm -f "$f" "${f}.sha256"
        done
fi

log_info "Done. Total backups: $(find "${BACKUP_DIR}" -name "*.sql.gz" -type f | wc -l)"
