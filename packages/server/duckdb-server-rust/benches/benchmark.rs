use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion};
use serde_json::to_value;
use std::sync::Arc;
use tokio::runtime::Runtime;

use duckdb_server::{handle, AppState, Command, ConnectionPool, QueryParams};

pub fn benchmark(c: &mut Criterion) {
    let db = ConnectionPool::new(":memory:", 10).unwrap();

    let state = Arc::new(AppState { db: Box::new(db) });

    let runtime = Runtime::new().unwrap();

    let mut group = c.benchmark_group("handle");
    let command = Command::Arrow;
    group.bench_with_input(
        BenchmarkId::from_parameter(to_value(&command).unwrap().to_string()),
        &command,
        |b, command| {
            b.to_async(&runtime).iter(|| {
                let params = QueryParams {
                    query_type: Some(command.clone()),
                    sql: Some("SELECT 1 AS foo".to_string()),
                    ..QueryParams::default()
                };
                handle(&state, params)
            })
        },
    );
    group.finish();
}

criterion_group!(benches, benchmark);
criterion_main!(benches);
