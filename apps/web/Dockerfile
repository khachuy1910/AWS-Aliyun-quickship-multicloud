FROM node:22.12.0-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/document-service/package.json apps/document-service/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/

RUN npm ci

FROM deps AS dev
COPY packages/contracts packages/contracts
COPY apps/web apps/web
EXPOSE 5173
CMD ["npm", "-w", "@quickship/web", "run", "dev"]

FROM dev AS builder
RUN npm -w @quickship/contracts run build && npm -w @quickship/web run build

FROM nginx:1.27.3-alpine AS runtime
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
