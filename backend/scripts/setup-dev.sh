#!/usr/bin/env bash

# ------------------------------------------------------------
# Strict mode
# ------------------------------------------------------------
set -eEuo pipefail

# ------------------------------------------------------------
# Resolve Paths
# ------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
VENV_DIR="${PROJECT_DIR}/.venv"
REQUIREMENTS_FILE="${PROJECT_DIR}/requirements/dev.txt"

# ------------------------------------------------------------
# Colors
# ------------------------------------------------------------
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

# ------------------------------------------------------------
# Logging
# ------------------------------------------------------------
log_info() {
  echo -e "${GREEN}[$(date +'%Y-%m-%dT%H:%M:%S%z')] [INFO] $*${NC}"
}

log_warn() {
  echo -e "${YELLOW}[$(date +'%Y-%m-%dT%H:%M:%S%z')] [WARN] $*${NC}"
}

log_error() {
  echo -e "${RED}[$(date +'%Y-%m-%dT%H:%M:%S%z')] [ERROR] $*${NC}" >&2
}

# ------------------------------------------------------------
# Cleanup handler
# ------------------------------------------------------------
cleanup() {
  exit_code=$?

  if [ "$exit_code" -ne 0 ]; then
      log_error "Dev setup failed with exit code ${exit_code}"
  else
      echo -e "\n${CYAN}==============================================${NC}"
      log_info "Development environment ready 🚀"
      echo -e "${CYAN}==============================================${NC}"

      echo -e "\nActivate environment:"
      echo -e "  ${YELLOW}source .venv/bin/activate${NC}"

      echo -e "\nStart server:"
      echo -e "  ${YELLOW}python manage.py runserver${NC}\n"
  fi
}

trap cleanup EXIT ERR INT TERM

# ------------------------------------------------------------
# Main
# ------------------------------------------------------------
main() {

log_info "Starting Django development setup..."

cd "${PROJECT_DIR}"

# ------------------------------------------------------------
# 1. Check Python
# ------------------------------------------------------------
if ! command -v python3 >/dev/null 2>&1; then
  log_error "Python3 is not installed."
  exit 1
fi

# ------------------------------------------------------------
# 2. Create Virtualenv
# ------------------------------------------------------------
if [ ! -d "${VENV_DIR}" ]; then
  log_info "Creating virtual environment..."
  python3 -m venv "${VENV_DIR}"
else
  log_info "Virtual environment already exists."
fi

# ------------------------------------------------------------
# 3. Activate Virtualenv
# ------------------------------------------------------------
log_info "Activating virtual environment..."

# shellcheck disable=SC1091
source "${VENV_DIR}/bin/activate"

# ------------------------------------------------------------
# 4. Install Dependencies
# ------------------------------------------------------------
if [ -f "${REQUIREMENTS_FILE}" ]; then
  log_info "Installing dependencies..."

  pip install --upgrade pip wheel
  pip install -r "${REQUIREMENTS_FILE}"

else
  log_error "Missing requirements file: ${REQUIREMENTS_FILE}"
  exit 1
fi

# ------------------------------------------------------------
# 5. Environment File
# ------------------------------------------------------------
if [ -f ".env.example" ] && [ ! -f ".env" ]; then

  log_info "Creating .env from template..."
  cp .env.example .env

  log_warn "Please review your .env configuration."

elif [ ! -f ".env" ]; then
  log_warn ".env file not found. Please create one."
fi

# ------------------------------------------------------------
# 6. Run Django Migrations
# ------------------------------------------------------------
log_info "Applying database migrations..."

python manage.py migrate

log_info "Setup tasks finished."

}

main "$@"