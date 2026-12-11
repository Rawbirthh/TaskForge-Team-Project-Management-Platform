# TaskForge Case Study

## Overview
TaskForge is a portfolio full-stack team project management platform built as a single Express API + single React app. It demonstrates multi-tenant workspace collaboration, secure auth, task workflows, realtime collaboration, background jobs, and operational hardening.

## Problem / goal
Build a realistic mini-Jira-style product that is small enough to understand but strong enough to show real engineering decisions: tenant isolation, transactional integrity, realtime delivery, async jobs, and deployable documentation.

## Architecture
- **Frontend:** React 19 + TypeScript + Vite, React Router, TanStack Query, Tailwind, Radix primitives.
- **Backend:** Node.js + Express 5 + TypeScript (strict), REST under `/api/v1`, Zod validation at boundaries.
- **Data:** MySQL/MariaDB + Prisma ORM/migrations. Committed DB state is authoritative.
- **Realtime:** Socket.IO for live delivery (after-commit events), not a second data store.
- **Async:** BullMQ + Redis worker for reminders, notification fan-out, exports, cleanup, and recurrence dispatch.
- **Storage:** local-first private file storage abstraction for attachments/exports (S3-compatible design path).

## Key engineering decisions
- **One app, clear boundaries:** routes/controllers/middleware/schemas/services where needed; no microservices or modular-monolith overengineering.
- **Security first:** DB-backed sessions, JWT access tokens + rotating refresh cookies, Zod validation, explicit authZ/resource checks, DTO-shaped responses.
- **Tenant isolation:** every workspace-scoped query/action checks membership/access; IDs from clients are never trusted for authorization.
- **Transactional integrity:** multi-record writes use Prisma transactions; side effects/realtime publish happen after commit.
- **Reliable async work:** durable outbox + idempotent job handlers for retry-safe delivery.
- **Pragmatic UX:** server-state via TanStack Query, accessible UI primitives, loading/empty/error states, board/list/search/analytics workflows.

## What was built (high level)
- Foundation, auth/profile, workspaces/members/roles, projects/memberships.
- Workflow statuses, tasks, list/board, drag-and-drop movement, subtasks.
- Comments/mentions, attachments, activity history, watchers.
- Socket.IO realtime, notifications, reminders, outbox/BullMQ worker.
- Search, My Work, saved views, analytics, milestones, dependencies, recurrence, templates/checklists.
- Audit log, workspace archive/export/deletion lifecycle, hardening/ops docs, CI/deployment/demo materials.

## Tradeoffs / limitations
- Single API instance realtime (no Redis Socket.IO adapter).
- Local storage is demo-friendly but needs persistent disk/S3-compatible provider for production-style durability.
- No billing/SSO/microservices/mobile app/public API.
- Some hardening verification items may be environment-dependent (DB/Redis/browser/manual smoke) and must be reported truthfully.

## Verification approach
- Prisma schema validation + real MySQL test migrations in CI.
- Unit/integration tests (Vitest/Supertest), web tests (Vitest/Testing Library), Playwright smoke e2e.
- Lint, typecheck, format check, production builds.
- Manual smoke checklist for deployment/demo flows.
