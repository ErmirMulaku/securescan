# SecureScan

A Vue 3 web app that grades a website's security headers and reads `npm audit` reports.

- `web/`: Vue 3 + Vite + TypeScript (Vue Router, Pinia, Axios)
- `api/`: NestJS + Prisma (PostgreSQL 16)

## Getting started

Requires Node 22 (`nvm use`) and Docker.

```sh
cp .env.example .env            # database credentials for docker compose
cp api/.env.example api/.env    # DATABASE_URL must match the credentials above
npm install
docker compose up -d            # PostgreSQL on 127.0.0.1:5432
npm run db:migrate -w api       # create the tables
npm run db:seed -w api          # admin + viewer accounts (set SEED_* in api/.env first)
npm run dev                     # web on http://localhost:5173, API on http://127.0.0.1:3000
```

Open http://localhost:5173 and sign in with a seeded account, or create one on the register page.

### Production mode, locally

```sh
npm run build
npm run start:prod              # http://127.0.0.1:3000: the app and /api on one origin
```

## Commands

| Command                     | What it does                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `docker compose up -d`      | Start PostgreSQL                                                                                     |
| `npm run db:migrate -w api` | Apply database migrations                                                                            |
| `npm run db:seed -w api`    | Create the admin and viewer accounts from `api/.env`                                                 |
| `npm run dev`               | Start web and API together                                                                           |
| `npm run build`             | Build both apps                                                                                      |
| `npm run start:prod`        | Run the production build: one server, one port, full security headers                                |
| `npm run lint`              | Lint and format-check both apps                                                                      |
| `npm test`                  | Run all unit tests (no database needed)                                                              |
| `npm run test:e2e`          | Build, then API tests (separate test database) and Playwright against the dev and production servers |
| `npm run format`            | Format everything with Prettier                                                                      |
