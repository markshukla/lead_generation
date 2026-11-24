#!/usr/bin/env bash
# Starts the backend and frontend. Assumes setup is already done. Ctrl+C stops both.
# Run from Git Bash: bash scripts/startlocal.sh

cd "$(dirname "$0")/.." || exit 1

# Plain kill leaves Windows child processes running, so stop each whole process tree.
cleanup() {
  trap '' INT TERM
  for pid in $(jobs -p); do
    winpid=$(cat "/proc/$pid/winpid" 2>/dev/null) &&
      MSYS_NO_PATHCONV=1 taskkill /PID "$winpid" /T /F >/dev/null 2>&1
  done
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# Backend: http://127.0.0.1:8000
(cd backend && exec ./venv/Scripts/python.exe manage.py runserver) &

# Frontend: http://localhost:3000 (same as "npm run dev")
(cd frontend && NODE_ENV=development exec node node_modules/next/dist/bin/next dev) &

wait
