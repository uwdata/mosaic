use anyhow::Result;
use axum::{
    extract::{Query, State},
    http::Method,
    response::Json,
    routing::get,
    Router,
};
use std::sync::Arc;
use std::time::Duration;
use tower_http::cors::{Any, CorsLayer};
use tower_http::{compression::CompressionLayer, trace::TraceLayer};

use crate::db::{ConnectionPool, DEFAULT_PREAGG_SCHEMA};
use crate::interfaces::{AppError, AppState, QueryParams, QueryResponse};
use crate::query;

#[axum::debug_handler]
async fn handle_get(
    State(state): State<Arc<AppState>>,
    Query(params): Query<QueryParams>,
) -> Result<QueryResponse, AppError> {
    query::handle(&state, params).await
}

pub const DEFAULT_DB_PATH: &str = ":memory:";
pub const DEFAULT_CONNECTION_POOL_SIZE: u32 = 10;

#[axum::debug_handler]
async fn handle_post(
    State(state): State<Arc<AppState>>,
    Json(params): Json<QueryParams>,
) -> Result<QueryResponse, AppError> {
    query::handle(&state, params).await
}

pub fn app(
    db_path: Option<&str>,
    connection_pool_size: Option<u32>,
    preagg_schema: Option<&str>,
) -> Result<Router> {
    // Database and state setup
    let db = ConnectionPool::new(
        db_path.unwrap_or(DEFAULT_DB_PATH),
        connection_pool_size.unwrap_or(DEFAULT_CONNECTION_POOL_SIZE),
    )?
    .with_preagg_schema(preagg_schema.unwrap_or(DEFAULT_PREAGG_SCHEMA));

    let state = Arc::new(AppState { db: Box::new(db) });

    // CORS setup
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::OPTIONS, Method::POST, Method::GET])
        .allow_headers(Any)
        .max_age(Duration::from_secs(60) * 60 * 24);

    // Router setup
    Ok(Router::new()
        .route("/", get(handle_get).post(handle_post))
        .with_state(state)
        .layer(cors)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http()))
}
