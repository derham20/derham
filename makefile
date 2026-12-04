.PHONY: up down reset logs test check-frontend seed-law

up: ## Build and start everything (client, server, postgres, redis)
	@test -f .env || cp .env.example .env
	docker compose up --build -d
	@echo ""
	@echo "  App:  http://localhost:3001"
	@echo "  API:  http://localhost:8000/docs"
	@echo "  Files (RustFS console): http://localhost:9001"

down: ## Stop everything (keeps the database)
	docker compose down

reset: ## Wipe the database and start fresh (needed after a schema change)
	docker compose down -v
	$(MAKE) up

logs: ## Follow the server logs
	docker compose logs -f server

seed-law: ## Load the Algerian law corpus + seed policies, embed new articles (cached: never paid twice)
	docker compose up -d postgres
	cd apps/server && PYTHONPATH=src uv run python -m app.modules.legal.seed

test: ## Backend tests (needs postgres, redis and rustfs)
	docker compose up -d postgres redis rustfs
	cd apps/server && uv run pytest -q

check-frontend: ## Install, type-check and build the client
	cd apps/client && pnpm install --frozen-lockfile && pnpm exec tsc --noEmit && pnpm exec vite build
