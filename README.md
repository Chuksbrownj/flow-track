# FlowTrack

A training management system for students, attendance, scores, exams, schedule, and reports.

🔗 **Live:** https://flow-track-gilt.vercel.app

## Stack
- Next.js + TypeScript
- Tailwind CSS + shadcn/ui
- Drizzle ORM + Neon PostgreSQL
- Auth.js
- Recharts

## Roles
- **Student**: Sign in with registration code. Manage attendance, exams, and scores.
- **Admin**: Manages training, attendance, scores, exams, and reports.
- **Master Admin**: Full access, plus staff management.

## Getting Started

1. Clone and install
   ```bash
   git clone https://github.com/Chuksbrownj/flow-track.git
   cd flow-track
   npm install
   ```

2. Setup Environment
   Create a `.env` file based on `.env.example`:
   ```
   DATABASE_URL=your_postgres_url
   AUTH_SECRET=your_auth_secret
   ```

3. Run
   ```bash
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

## Tests
- `npm test` — unit tests
- `npm run test:integration` — integration tests (requires `DATABASE_URL`)

## Deployment
Set up the necessary environment variables in your hosting provider and deploy. Migrations run automatically.

## License
MIT
