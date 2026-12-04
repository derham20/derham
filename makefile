.PHONY: up down reset logs test check-frontend seed-law data-fetch data-export data-import mail-test

FILE ?= derham-data.tar

up: data-fetch ## Build and start everything (client, server, postgres, redis)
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

data-fetch: ## First run: clone the law repo, download the data export from Drive, import it into an empty database
	@test -f .env || cp .env.example .env
	bash scripts/fetch-data.sh

data-export: ## Save the database (law corpus + embeddings, policies, accounts, contracts, chats) and uploaded files to derham-data.tar
	bash scripts/data.sh export $(FILE)

data-import: ## Load a data-export on this machine (replaces its database): make data-import FILE=derham-data.tar
	@test -f .env || cp .env.example .env
	YES=$(YES) bash scripts/data.sh import $(FILE)

test: ## Backend tests (needs postgres, redis and rustfs)
	docker compose up -d postgres redis rustfs
	cd apps/server && uv run pytest -q

check-frontend: ## Install, type-check and build the client
	cd apps/client && pnpm install --frozen-lockfile && pnpm exec tsc --noEmit && pnpm exec vite build

mail-test: ## Send one test email with the SMTP settings in .env: make mail-test TO=you@example.com
	@test -n "$(TO)" || (echo "Usage: make mail-test TO=you@example.com" && exit 1)
	cd apps/server && PYTHONPATH=src uv run python -m app.core.mail $(TO)
