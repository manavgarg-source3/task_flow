# TaskFlow

TaskFlow is a task management system with a TypeScript/Express backend and a React Native mobile app.

## Repository layout

- `backend/` — API, background workers, Prisma schema, and backend tests.
- `mobile/` — React Native app for Android and iOS.
- `docs/` — product requirements and implementation notes.

## Development

Install dependencies in each project directory, then follow the setup guides:

- Backend: [`backend/README.md`](backend/README.md)
- Mobile: [`mobile/README.md`](mobile/README.md)
- Database CSV Export & Safe Import Tool: [`docs/database-transfer/README.md`](docs/database-transfer/README.md)

Keep local credentials in ignored `.env` files. Use the checked-in `.env.example` files as templates.
