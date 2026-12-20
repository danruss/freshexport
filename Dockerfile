FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY public/ public/
COPY src/ src/
COPY scripts/assets.mjs scripts/local.mjs scripts/
USER node
CMD ["node", "scripts/local.mjs", "--container"]
