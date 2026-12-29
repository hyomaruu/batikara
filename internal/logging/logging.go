package logging

import (
	"context"
	"log/slog"
	"os"
	"strings"
)

// ctxKey adalah kunci context untuk correlation ID.
type ctxKey struct{}

// FromContext mengambil correlation ID dari context, atau "" bila tidak ada.
func FromContext(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	if v, ok := ctx.Value(ctxKey{}).(string); ok {
		return v
	}
	return ""
}

// WithCorrelationID mengembalikan context yang membawa correlation ID.
func WithCorrelationID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}

// New membuat slog.Logger JSON ke stdout dengan level tertentu.
func New(level string) *slog.Logger {
	var lv slog.Level
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "debug":
		lv = slog.LevelDebug
	case "warn", "warning":
		lv = slog.LevelWarn
	case "error":
		lv = slog.LevelError
	default:
		lv = slog.LevelInfo
	}
	h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: lv})
	return slog.New(h)
}

// korelasi adalah handler yang menyisipkan correlation_id dari context.
type korelasi struct{ next slog.Handler }

func (k korelasi) Enabled(ctx context.Context, level slog.Level) bool {
	return k.next.Enabled(ctx, level)
}

func (k korelasi) Handle(ctx context.Context, r slog.Record) error {
	if id := FromContext(ctx); id != "" {
		r.AddAttrs(slog.String("correlation_id", id))
	}
	return k.next.Handle(ctx, r)
}

func (k korelasi) WithAttrs(attrs []slog.Attr) slog.Handler {
	return korelasi{next: k.next.WithAttrs(attrs)}
}

func (k korelasi) WithGroup(name string) slog.Handler {
	return korelasi{next: k.next.WithGroup(name)}
}

// Wrap membungkus logger agar setiap record membawa correlation_id dari context.
func Wrap(l *slog.Logger) *slog.Logger {
	return slog.New(korelasi{next: l.Handler()})
}
