import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import url from 'node:url';
import { parseArgs } from 'node:util';
import { findCertificates } from './https.js';

export function parseServerArgs(args) {
  const { values, positionals } = parseArgs({
    args,
    options: { port: { type: 'string', short: 'p', default: '3000' } },
    allowPositionals: true
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`invalid --port value: ${values.port}`);
  }
  return { dbPath: positionals[0] ?? ':memory:', port };
}

export function dataServer(db, {
  rest = true,
  port = 3000,
  preaggSchema = 'mosaic'
} = {}) {
  const handleQuery = queryHandler(db, { preaggSchema });
  const certificates = findCertificates();
  const secure = !!certificates;
  const app = createHTTPServer(handleQuery, rest, certificates);

  const server = app.listen(port);
  console.log(`Data server running on port ${port}`);
  if (secure) console.log(`  TLS certificate: ${certificates.cert}`);
  if (rest) console.log(`  http${secure ? 's' : ''}://localhost:${port}/`);
  return server;
}

function createHTTPServer(handleQuery, rest, certificates) {
  const app = certificates
    ? http2.createSecureServer({
        cert: readFileSync(certificates.cert),
        key: readFileSync(certificates.key),
        allowHTTP1: true
      })
    : http.createServer();
  return app.on('request', (req, resp) => {
    const res = httpResponse(resp);
    if (!rest) {
      res.done();
      return;
    }

    resp.setHeader('Access-Control-Allow-Origin', '*');
    resp.setHeader('Access-Control-Request-Method', '*');
    resp.setHeader('Access-Control-Allow-Methods', 'OPTIONS, POST, GET');
    resp.setHeader('Access-Control-Allow-Headers', '*');
    resp.setHeader('Access-Control-Max-Age', 2592000);

    switch (req.method) {
      case 'OPTIONS':
        res.done();
        break;
      case 'GET':
        handleQuery(res, url.parse(req.url, true).query);
        break;
      case 'POST': {
        const chunks = [];
        req.on('error', err => res.error(err, 500));
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => handleQuery(res, Buffer.concat(chunks)));
        break;
      }
      default:
        res.error(`Unsupported HTTP method: ${req.method}`, 400);
    }
  });
}

export function queryHandler(db, { preaggSchema = 'mosaic' } = {}) {
  // query request handler
  return async (res, data) => {
    const t0 = performance.now();

    // parse incoming query
    let query;
    try {
      query = JSON.parse(data);
    } catch (err) {
      res.error(err, 400);
      return;
    }

    try {
      const { sql, type } = query;
      if (type == null) {
        res.error('missing required \'type\' parameter', 400);
        return;
      }
      if (typeof sql !== 'string') {
        res.error('missing required \'sql\' parameter', 400);
        return;
      }
      console.log(`> ${String(type).toUpperCase()} ${sql}`);

      // process query and return result
      switch (type) {
        case 'exec':
          // Execute query with no return value
          await db.exec(sql);
          res.done();
          break;
        case 'arrow':
          // Apache Arrow response format
          res.arrow(await db.arrowBuffer(sql));
          break;
        case 'preagg':
          res.json(await preagg(db, preaggSchema, sql));
          break;
        default:
          res.error(`Unrecognized command: ${type}`, 400);
      }
    } catch (err) {
      res.error(err, 500);
    }

    console.log('REQUEST', (performance.now() - t0).toFixed(1));
  };
}

async function preagg(db, schemaName, sql) {
  const [{ catalog }] = await db.query('SELECT current_database() AS catalog');
  const table = `preagg_${createHash('sha256').update(sql).digest('hex').slice(0, 16)}`;
  // a bare `schema.name` is ambiguous when a database has the schema's name
  const schema = `${quote(catalog)}.${quote(schemaName)}`;
  await db.exec(`CREATE SCHEMA IF NOT EXISTS ${schema}; CREATE TABLE IF NOT EXISTS ${schema}."${table}" AS ${sql}`);
  return { reference: [catalog, schemaName, table], createdAt: new Date().toISOString() };
}

function quote(name) {
  return `"${name.replaceAll('"', '""')}"`;
}

function httpResponse(res) {
  return {
    arrow(data) {
      res.setHeader('Content-Type', 'application/vnd.apache.arrow.stream');
      for (const chunk of data) res.write(chunk);
      res.end();
    },
    json(data) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    },
    done() {
      res.writeHead(200);
      res.end();
    },
    error(err, code) {
      console.error(err);
      res.writeHead(code);
      res.end(String(err));
    }
  }
}
