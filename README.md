# AppointFlow — Appointment Booking & Management System

Full-stack appointment booking and management platform built with **React.js**, **Tailwind CSS**, **Node.js**, **Express.js**, **PostgreSQL**, and **REST APIs**.

## Key Features

- **Role-Based Accounts & Authorization (`customer`, `provider`, `admin`)**:
  - JWT + `bcryptjs` authentication with role enforcement middleware (`authenticate`, `authorizeRoles`).
  - Self-registration for customers and service providers; admin accounts are seeded/managed centrally.
- **Double-Booking Prevention (PostgreSQL Transactions & Constraints)**:
  - Atomic `BEGIN ... COMMIT / ROLLBACK` transactions with `SELECT ... FOR UPDATE` row locking on `time_slots` and overlapping `appointments`.
  - Partial unique indexes (`uq_appointments_active_slot`, `uq_appointments_active_provider_start`) and optional `btree_gist` exclusion constraint (`excl_appointments_no_overlap`) prevent race-condition bookings and return HTTP `409 Conflict`.
  - Rescheduling executes inside a single transaction locking both old and new slots in deterministic ID order to avoid deadlocks.
- **Service Provider Tools**:
  - Create, pause/activate, and delete/archive services (duration, category, price).
  - Create single time slots or bulk-generate recurring weekday slots, block/unblock slots, and manage bookings (`confirm`, `complete`, `no_show`, `cancel`).
- **Customer Tools**:
  - Browse active verified providers, view offered services, inspect calendar-based availability, book appointments, reschedule, cancel, and track status + full audit history.
- **Administrator Dashboard**:
  - System-wide KPIs (users, bookings, revenue, open slots), calendar overview, user activation/suspension, provider verification, and platform email notification audit log.
- **Email Notifications**:
  - Uses `nodemailer` over SMTP when `SMTP_HOST` is configured, and persists every notification in the PostgreSQL `email_notifications` table.

## Setup & Commands

1. Configure `server/.env` (copy from `server/.env.example`) with your PostgreSQL `DATABASE_URL`:
   ```env
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/appointment_booking
   JWT_SECRET=your-secret-key
   ```
2. Install dependencies:
   ```bash
   npm run install:all
   ```
3. Initialize schema & seed demo accounts:
   ```bash
   npm run db:init
   npm run db:seed
   ```
4. Run development servers (Express API on `:5000`, React + Vite on `:5173`):
   ```bash
   npm run dev
   ```
5. Build frontend for production and run single-server mode:
   ```bash
   npm run build
   npm start
   ```
6. Run automated PostgreSQL integration tests:
   ```bash
   npm test
   ```

## Demo Accounts (seeded by `npm run db:seed`)

All demo accounts use password `Password123!`:
- **Customer**: `customer@appointflow.dev`
- **Service Provider**: `maya@appointflow.dev` (or `marcus@appointflow.dev`)
- **Administrator**: `admin@appointflow.dev`
