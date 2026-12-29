FROM golang:1.27-bookworm AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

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
