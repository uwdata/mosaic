package server

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/uwdata/mosaic/packages/server/duckdb-server-go/pkg/query"
)

var (
	errMethodNotAllowed   = errors.New("server: method not allowed")
	errUnsupportedCommand = errors.New("server: unsupported command")
)

type errorResponse struct {
	status    int
	code      string
	reference *query.Reference
}

func (r errorResponse) envelope(err error) map[string]any {
	result := map[string]any{"error": err.Error(), "code": r.code}
	if r.reference != nil {
		result["reference"] = *r.reference
	}
	return result
}

func classifyError(err error) errorResponse {
	tooLarge, _ := errors.AsType[*http.MaxBytesError](err)
	missing, _ := errors.AsType[*query.MissingPreAggregateError](err)
	_, isDetails := errors.AsType[query.ErrorDetails](err)
	switch {
	case tooLarge != nil:
		return errorResponse{status: http.StatusRequestEntityTooLarge, code: "bad_request"}
	case errors.Is(err, errMethodNotAllowed):
		return errorResponse{status: http.StatusMethodNotAllowed, code: "bad_request"}
	case errors.Is(err, ErrUnauthenticated):
		return errorResponse{status: http.StatusUnauthorized, code: "unauthenticated"}
	case errors.Is(err, ErrPermissionDenied):
		return errorResponse{status: http.StatusForbidden, code: "forbidden"}
	case errors.Is(err, ErrInvalidCommand):
		return errorResponse{status: http.StatusBadRequest, code: "bad_request"}
	case missing != nil:
		return errorResponse{status: http.StatusNotFound, code: "table_not_found", reference: &missing.Reference}
	case errors.Is(err, errUnsupportedCommand), errors.Is(err, query.ErrExecWithValidation):
		return errorResponse{status: http.StatusBadRequest, code: "unsupported_command"}
	case errors.Is(err, query.ErrInvalidPolicy):
		return errorResponse{status: http.StatusInternalServerError, code: "internal_error"}
	case errors.Is(err, query.ErrAccessDenied):
		return errorResponse{status: http.StatusForbidden, code: "forbidden"}
	case errors.Is(err, query.ErrUnsupportedStatement), isDetails:
		return errorResponse{status: http.StatusBadRequest, code: "bad_request"}
	case errors.Is(err, context.DeadlineExceeded):
		return errorResponse{status: http.StatusGatewayTimeout, code: "deadline_exceeded"}
	default:
		return errorResponse{status: http.StatusInternalServerError, code: "internal_error"}
	}
}

func (s *handler) writeError(w http.ResponseWriter, r *http.Request, err error) {
	response := classifyError(err)
	if !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
		level := slog.LevelWarn
		if response.status >= http.StatusInternalServerError {
			level = slog.LevelError
		}
		s.logger.Log(r.Context(), level, "server: request failed", "status", response.status, "error", err)
	}
	w.Header().Set("Content-Type", jsonContentType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(response.status)
	if err := json.NewEncoder(w).Encode(response.envelope(err)); err != nil {
		s.logger.Error("server: failed to write error response", "error", err)
	}
}
