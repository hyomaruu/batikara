package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type deadlineWriter struct {
	http.ResponseWriter
	deadlineCalls chan struct{}
	deadline      time.Time
}

func newDeadlineWriter() *deadlineWriter {
	return &deadlineWriter{
		ResponseWriter: httptest.NewRecorder(),
		deadlineCalls:  make(chan struct{}, 1),
	}
}

func (d *deadlineWriter) SetWriteDeadline(t time.Time) error {
	d.deadline = t
	d.deadlineCalls <- struct{}{}
	return nil
}

func TestStatusRecorderUnwrapAndWriteDeadline(t *testing.T) {
	aw := newDeadlineWriter()
	rec := &statusRecorder{ResponseWriter: aw}

	if got := rec.Unwrap(); got != aw {
		t.Fatalf("Unwrap() = %v, want %v", got, aw)
	}

	err := http.NewResponseController(rec).SetWriteDeadline(time.Time{})
	if err != nil {
		t.Fatalf("SetWriteDeadline unexpected error: %v", err)
	}
	select {
	case <-aw.deadlineCalls:
	default:
		t.Fatalf("SetWriteDeadline not called on underlying writer")
	}
	if !aw.deadline.IsZero() {
		t.Fatalf("deadline = %v, want zero time", aw.deadline)
	}
}

func TestHandleStockEventsClearsWriteDeadline(t *testing.T) {
	srv, _, admin, _ := newAuthTestServer(t)
	aw := newDeadlineWriter()
	ctx, cancel := context.WithCancel(context.Background())
	req := httptest.NewRequest(http.MethodGet, "/api/events", nil).WithContext(ctx)
	admin.apply(req)

	done := make(chan struct{})
	go func() {
		srv.handleStockEvents(&statusRecorder{ResponseWriter: aw}, req)
		close(done)
	}()

	select {
	case <-aw.deadlineCalls:
	case <-done:
		t.Fatalf("handleStockEvents returned before setting deadline")
	case <-time.After(2 * time.Second):
		t.Fatalf("SetWriteDeadline not called")
	}
	cancel()
	<-done
	if !aw.deadline.IsZero() {
		t.Fatalf("deadline = %v, want zero time", aw.deadline)
	}
}
