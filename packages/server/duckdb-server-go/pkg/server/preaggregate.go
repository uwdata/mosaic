package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"

	"github.com/uwdata/mosaic/packages/server/duckdb-server-go/pkg/query"
)

const defaultPreaggregateSchema = "mosaic_preagg"

// PreAggregateOptions configures server-owned preaggregation. T is the
// application payload type decoded from each command envelope, as in WithAuthorizer.
type PreAggregateOptions[T any] struct {
	// Materializer chooses the physical form of managed tables; nil uses query.TableMaterializer.
	Materializer query.Materializer
	// Namespace returns the catalog and schema this caller's tables live in;
	// nil uses the "mosaic_preagg" schema of the current catalog. HTTP GET
	// commands carry the zero value of T.
	Namespace func(context.Context, Command[T]) (query.Namespace, error)
	// TableName returns the table name for a preagg command given the SQL's
	// 64-char hex SHA-256 digest. Nil uses "preagg_" + hash. Distinct SELECTs
	// must map to distinct names.
	TableName func(context.Context, Command[T], string) (string, error)
}

type preaggregateConfig struct {
	materializer query.Materializer
	customNames  bool
	resolve      func(context.Context, queryParams, string) (query.Reference, error)
}

func defaultPreaggregateTarget(context.Context, queryParams, string) (query.Reference, error) {
	return query.Reference{Schema: defaultPreaggregateSchema}, nil
}

func WithPreaggregation[T any](options PreAggregateOptions[T]) Option {
	return optionFunc(func(cfg *config) error {
		resolve := defaultPreaggregateTarget
		if options.Namespace != nil || options.TableName != nil {
			resolve = func(ctx context.Context, params queryParams, hash string) (query.Reference, error) {
				command, err := decodeCommand[T](params)
				if err != nil {
					return query.Reference{}, err
				}
				ns := query.Namespace{Schema: defaultPreaggregateSchema}
				if options.Namespace != nil {
					ns, err = options.Namespace(ctx, command)
					if err != nil {
						return query.Reference{}, err
					}
				}
				ref := query.Reference{Catalog: ns.Catalog, Schema: ns.Schema}
				if hash != "" && options.TableName != nil {
					ref.Table, err = options.TableName(ctx, command, hash)
					if err != nil {
						return query.Reference{}, err
					}
				}
				return ref, nil
			}
		}
		cfg.preaggregate = preaggregateConfig{
			materializer: options.Materializer,
			customNames:  options.TableName != nil,
			resolve:      resolve,
		}
		return nil
	})
}

func (s *handler) queryPreaggregate(r *http.Request, params queryParams, policy *query.ValidationPolicy) ([]byte, error) {
	ctx := r.Context()
	if *params.Type == CommandPreagg {
		sum := sha256.Sum256([]byte(*params.SQL))
		ref, err := s.preaggregateResolve(ctx, params, hex.EncodeToString(sum[:]))
		if err != nil {
			return nil, err
		}
		table, err := s.preaggregator.Materialize(ctx, ref, *params.SQL, policy)
		if err != nil {
			return nil, err
		}
		return json.Marshal(table)
	}
	ref, err := s.preaggregateResolve(ctx, params, "")
	if err != nil {
		return nil, err
	}
	return s.preaggregator.Query(ctx, query.Namespace{Catalog: ref.Catalog, Schema: ref.Schema}, *params.SQL, policy)
}
