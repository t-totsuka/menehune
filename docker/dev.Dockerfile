# Development image shared by the deps, migrate, api and web services (design.md "DevEnvironment").
# The repository is bind-mounted at /workspace; dependencies are installed by the `deps` service.
FROM node:24-bookworm-slim

ENV COREPACK_HOME=/opt/corepack \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# pnpm is pinned by package.json "packageManager"; prepare the same version at build time so a
# container does not download it on every start.
RUN corepack enable \
 && mkdir -p "$COREPACK_HOME" /pnpm-store /workspace \
 && chown node:node "$COREPACK_HOME" /pnpm-store /workspace

# uid 1000 matches the WSL user, so files written into the bind mount stay owned by the developer.
USER node
WORKDIR /workspace

# Running pnpm once as the runtime user fetches the full pnpm 12 distribution into COREPACK_HOME,
# so containers never download it at start-up (and never need write access there).
RUN corepack prepare pnpm@12.28.0 --activate && pnpm --version
