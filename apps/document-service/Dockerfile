
FROM node:22.12.0-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/document-service/package.json apps/document-service/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/

RUN npm ci

COPY packages/contracts packages/contracts
COPY apps/document-service apps/document-service
RUN npm -w @quickship/contracts run build && npm -w @quickship/document-service run build

FROM node:22.12.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/document-service/package.json apps/document-service/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/

RUN npm ci --omit=dev --workspace=@quickship/contracts --workspace=@quickship/document-service

COPY --from=builder /app/packages/contracts/dist packages/contracts/dist
COPY --from=builder /app/apps/document-service/dist apps/document-service/dist
COPY --from=builder /app/apps/document-service/assets apps/document-service/assets

EXPOSE 4000
CMD ["node", "apps/document-service/dist/server.js"]
