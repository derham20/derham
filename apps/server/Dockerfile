FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.9.9 /uv /bin/uv

# PDFs of contracts (WeasyPrint): Pango shapes and orders Arabic and mixed Arabic/Latin lines. Fonts that keep a
# document's proportions: Liberation (sized like Times New Roman, Arial, Courier New), Carlito and Caladea (like
# Calibri and Cambria), Amiri (Arabic, Naskh) and DejaVu (everything else).
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 \
        fonts-dejavu-core fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-hosny-amiri \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PATH="/app/.venv/bin:$PATH"

# Deps first so code changes don't bust the dependency layer.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src ./src

RUN useradd --create-home app
USER app

EXPOSE 8000
CMD ["fastapi", "run", "src/app/main.py", "--host", "0.0.0.0", "--port", "8000"]
