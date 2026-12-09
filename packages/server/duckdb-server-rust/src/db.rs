use anyhow::Result;
use async_trait::async_trait;
use duckdb::DuckdbConnectionManager;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError, Weak};
use tokio::sync::Mutex as AsyncMutex;

#[async_trait]
pub trait Database: Send + Sync {
    async fn execute(&self, sql: &str) -> Result<()>;
    async fn get_arrow(&self, sql: &str) -> Result<Vec<u8>>;
    /// Materialize a SELECT query and return the table's name parts.
    async fn preagg(&self, sql: &str) -> Result<Vec<String>>;
}

pub const DEFAULT_PREAGG_SCHEMA: &str = "mosaic";

pub struct ConnectionPool {
    pool: r2d2::Pool<DuckdbConnectionManager>,
    preagg_schema: String,
    schema: Arc<Mutex<()>>,
    builds: Mutex<HashMap<String, Weak<AsyncMutex<()>>>>,
}

impl ConnectionPool {
    pub fn new(db_path: &str, pool_size: u32) -> Result<Self> {
        let manager = DuckdbConnectionManager::file(db_path)?;
        let pool = r2d2::Pool::builder().max_size(pool_size).build(manager)?;
        Ok(Self {
            pool,
            preagg_schema: DEFAULT_PREAGG_SCHEMA.to_string(),
            schema: Arc::default(),
            builds: Mutex::default(),
        })
    }

    /// Set the schema in which to create pre-aggregated tables.
    pub fn with_preagg_schema(mut self, schema: &str) -> Self {
        self.preagg_schema = schema.to_string();
        self
    }

    async fn run<T, F>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&duckdb::Connection) -> Result<T> + Send + 'static,
        T: Send + 'static,
    {
        let pool = self.pool.clone();
        tokio::task::spawn_blocking(move || f(&*pool.get()?)).await?
    }
}

#[async_trait]
impl Database for ConnectionPool {
    async fn execute(&self, sql: &str) -> Result<()> {
        let sql = sql.to_string();
        self.run(move |conn| Ok(conn.execute_batch(&sql)?)).await
    }

    async fn get_arrow(&self, sql: &str) -> Result<Vec<u8>> {
        let sql = sql.to_string();
        self.run(move |conn| {
            let mut stmt = conn.prepare(&sql)?;
            let arrow = stmt.query_arrow([])?;
            let schema = arrow.get_schema();

            let mut buffer: Vec<u8> = Vec::new();
            {
                let schema_ref = schema.as_ref();
                let mut writer = arrow::ipc::writer::FileWriter::try_new(&mut buffer, schema_ref)?;

                for batch in arrow {
                    writer.write(&batch)?;
                }

                writer.finish()?;
            }

            Ok(buffer)
        })
        .await
    }

    async fn preagg(&self, sql: &str) -> Result<Vec<String>> {
        let query = sql.to_string();
        let hash: String = self
            .run(move |conn| Ok(conn.query_row("SELECT sha256(?)", [query], |row| row.get(0))?))
            .await?;
        let table = format!("preagg_{}", &hash[..16]);

        // Concurrent creates of the same catalog entry on pooled connections
        // fail with a DuckDB write-write conflict, so each name builds once.
        let build = {
            let mut builds = self.builds.lock().unwrap_or_else(PoisonError::into_inner);
            builds.retain(|_, build| build.strong_count() > 0);
            match builds.get(&table).and_then(Weak::upgrade) {
                Some(build) => build,
                None => {
                    let build = Arc::new(AsyncMutex::new(()));
                    builds.insert(table.clone(), Arc::downgrade(&build));
                    build
                }
            }
        };
        let guard = build.lock_owned().await;

        let sql = sql.to_string();
        let name = table.clone();
        let preagg_schema = self.preagg_schema.clone();
        let schema_lock = self.schema.clone();
        let catalog = self
            .run(move |conn| {
                // The build outlives a dropped request, so it owns the guard.
                let _guard = guard;
                let catalog: String =
                    conn.query_row("SELECT current_database()", [], |row| row.get(0))?;
                // A bare `schema.name` is ambiguous when a database has the schema's name.
                let schema = format!("{}.{}", quote(&catalog), quote(&preagg_schema));
                {
                    let _schema = schema_lock.lock().unwrap_or_else(PoisonError::into_inner);
                    conn.execute_batch(&format!("CREATE SCHEMA IF NOT EXISTS {schema}"))?;
                }
                conn.execute_batch(&format!(
                    "CREATE TABLE IF NOT EXISTS {schema}.\"{name}\" AS {sql}"
                ))?;
                Ok(catalog)
            })
            .await?;

        Ok(vec![catalog, self.preagg_schema.clone(), table])
    }
}

fn quote(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}
