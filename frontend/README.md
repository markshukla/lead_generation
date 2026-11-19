# Recruit.Pro — CRM Frontend

A modern AI-powered Recruitment CRM built with **Next.js 14**, TypeScript, and Tailwind CSS.

> 🔗 **GitHub Repository:** https://github.com/markshukla/lead_generation

---

## 🧰 Prerequisites

### Languages & Runtime


| Language | Version | Purpose |
|---|---|---|
| **TypeScript** | 5.x | Main frontend language |
| **JavaScript** | ES2020+ | Runtime / config files |
| **HTML/CSS** | — | Markup & styling (via Tailwind) |

### Install Node.js

This project requires **Node.js v18 or higher**.

**Option A — Official Installer (Recommended for beginners):**
1. Go to [https://nodejs.org](https://nodejs.org)
2. Download the **LTS** version and run the installer
3. Verify installation:
```bash
node -v   # should print v18.x.x or higher
npm -v    # should print 9.x.x or higher
```

**Option B — Using NVM (Node Version Manager):**
```bash
# Install nvm (macOS/Linux)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash

# Restart terminal, then install and use Node 18
nvm install 18
nvm use 18
```

---

## 🚀 First-Time Setup 

### 1. Clone the Repository

```bash
git clone https://github.com/markshukla/lead_generation.git
cd lead_generation
```

### 2. Checkout the Frontend Branch

```bash
git checkout frontend_dp
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env.local` file in the root of the frontend folder:

```bash
cp .env.example .env.local
```

Then open `.env.local` and set the backend API URL:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

> Resume autofill calls `POST /candidates/candidates/parse-resume/` on that backend. On a new machine, also copy `backend/.env.example` → `backend/.env` and install Python deps (`pip install -r requirements/dev.txt`).

### 5. Run the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🔗 Connecting to the Backend

This frontend connects to the **Django REST Framework** backend located in the `lead_generation_backend` folder (on the `dev_dp` branch of the same repo).

Make sure the backend is running first:
```bash
# In the backend directory
python manage.py runserver
```

---

## 📁 Project Structure

```
src/
├── app/
│   ├── (auth)/          # Login, Forgot Password pages
│   └── (dashboard)/     # Candidates, Leads, Dashboard pages
├── components/
│   ├── layout/          # Navbar, Sidebar, DashboardLayout
│   └── ui/              # Reusable UI components (Badge, Button, etc.)
├── hooks/               # Custom React hooks (useProfile, etc.)
├── modules/             # Feature-level service layers
│   ├── auth/
│   ├── candidates/
│   └── leads/
└── services/            # Global API client and route constants
```

---

## 🛠️ Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start development server on port 3000 |
| `npm run build` | Build for production |
| `npm run start` | Start production build |
| `npm run lint` | Run ESLint |

---

## 📦 Tech Stack

- **Framework:** Next.js 14 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **HTTP Client:** Axios
- **Icons:** Lucide React

---

## 🌿 Branch Info

| Branch | Purpose |
|---|---|
| `main` | Stable production-ready code |
| `frontend_dp` | Active frontend development branch |
