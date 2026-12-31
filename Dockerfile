FROM node:22-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Output diarahkan ke internal/frontendv2/dist oleh vite.config.ts (outDir)
RUN npm run build

FROM golang:1.27-bookworm AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
COPY --from=frontend /src/internal/frontendv2/dist ./internal/frontendv2/dist
RUN CGO_ENABLED=0 go build -tags frontendv2 -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app

COPY --from=build /out/server /app/server
COPY index.html /app/index.html
COPY static /app/static
COPY data.json /app/data.json

ENV APP_PORT=8080 \
    APP_DATA_DIR=/app \
    APP_ROOT_DIR=/app

EXPOSE 8080
USER nonroot:nonroot
VOLUME ["/app"]

HEALTHCHECK --interval=10s --timeout=2s --retries=5 \
  CMD ["/app/server", "-healthcheck"]

ENTRYPOINT ["/app/server"]
