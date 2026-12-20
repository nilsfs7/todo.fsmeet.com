# Todo

Task manager board. Uses FSMeet as a user base.

## Stack

- Next.js (port **3003**)
- FSMeet OAuth
- Docker / GitHub Actions → Docker Hub (`nilsfs7/fsmeet-todo`)

## Local development

```bash
cp .env.example .env
docker compose up -d mysql adminer
npm install
npm run dev
```

## AI Agent Access

See [docs/agents.md](docs/agents.md) for creating agent tokens, REST API endpoints (`/api/v1`), and MCP setup (`/api/v1/mcp`). Interactive Swagger docs for the REST API are served at `/api` (OpenAPI JSON at `/api/openapi.json`).
