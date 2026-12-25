# 🎬 Studio CRM

Complete CRM and business management system for wedding and event photography/videography studios.

## 🚀 Quick Start

### Prerequisites
- Node.js 20.19.x or 22.12+ (tested on Node 24)
- PostgreSQL 16 (local or Docker)

### 1. Start the Database

**Option A: Docker (Recommended)**

For a new local database, copy the root `.env.example` to `.env` and set a unique random `POSTGRES_PASSWORD`. Keep this file private. Docker requires the password and exposes PostgreSQL only on this computer.

```bash
docker compose up -d
```

An existing Docker volume keeps its existing database password; changing this environment variable does not rotate it. Do not remove the volume to change credentials.

**Option B: Local PostgreSQL**  
Make sure PostgreSQL is running and update both database URLs in `backend/.env`.

### 2. Setup Backend

For a fresh local database, copy `backend/.env.example` to `backend/.env`. Replace `REPLACE_WITH_LOCAL_PASSWORD` in both database URLs with your local database password (URL-encode any special characters). For Docker, use the same password as the root `.env`. Set a random `JWT_SECRET` of at least 32 characters, plus `INITIAL_OWNER_EMAIL` and a unique `INITIAL_OWNER_PASSWORD` of at least 14 characters and at most 72 bytes. The seed creates an owner only when no users exist; it leaves existing accounts unchanged. See the [setup guide](docs/employee-access.md) for deployment and access instructions.

Keep credentials in private environment files or the hosting provider's secret settings. Only sanitized examples belong in Git. Every `VITE_` variable is visible to browser users, so use them only for public configuration such as the API URL. The tracked `frontend/.env.production` contains only that public URL.

See [credential scanning and commit protection](docs/secret-scanning.md) for local checks and the optional commit hook.

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npx prisma db seed
npm run dev
```

### 3. Setup Frontend
```bash
cd frontend
npm install
npm run dev
```

### 4. Access the App
- Frontend: http://localhost:5173
- Backend API: http://localhost:5001/api
- Health Check: http://localhost:5001/api/health

### Upgrading an Existing Installation

Deploy the frontend and backend together. After building the backend, run `npm run db:upgrade` against the existing database before starting it. `npm start` and `npm run dev` also run this repeatable upgrade automatically. Do not reset or seed an existing database to apply these fixes.

See the [22 December issue review](docs/issue-review-2026-12-22.md) for the issue checklist, deployment steps and regression-test instructions.

### Employee access

Read the [setup, activation and rollback instructions](docs/employee-access.md) before deploying. Only an owner can create staff logins.

## 📦 Tech Stack
- **Frontend**: React + TypeScript + Vite + Tailwind CSS
- **Backend**: Express + TypeScript + Prisma ORM
- **Database**: PostgreSQL 16
- **Charts**: Recharts
- **Forms**: React Hook Form + Zod

## 🏗️ Modules
| Module | Description |
|--------|------------|
| Dashboard | KPI overview, revenue charts, alerts |
| Customers | Client management with financial summary |
| Leads | Inquiry tracking with status pipeline |
| Events | Wedding/event management with sub-events |
| Packages | Service package pricing & services |
| Contracts | Agreement with items & financial tracking |
| Payments | Transaction recording with validation |
| Invoices | Invoice generation & tracking |
| Team | Employee management & assignments |
| Tasks | Task assignment & status tracking |
| Deliverables | Photo/video delivery tracking |
| Reports | Revenue, customer, lead, event analytics |
| Notifications | Alert system |
| Search | Global search across modules |

## 📁 Project Structure
```
studio-crm/
├── backend/
│   ├── prisma/          # Schema & seed
│   └── src/
│       ├── config/      # App configuration
│       ├── controllers/ # Request handlers
│       ├── middleware/   # Auth, validation, errors
│       ├── routes/       # API routes
│       ├── utils/        # Helpers
│       └── validators/   # Zod schemas
├── frontend/
│   └── src/
│       ├── components/  # UI & layout components
│       ├── lib/         # API client, auth, utils
│       ├── pages/       # All page components
│       └── services/    # API service functions
└── docker-compose.yml
```

## 💰 Currency
All financial values are in **INR (₹)**.

## 📊 Seed Data
The seed command creates a single owner on an empty installation. It leaves existing accounts and business records unchanged.
