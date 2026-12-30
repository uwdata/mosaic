import { expect, describe, it } from 'vitest';
import { loadCSV, loadObjects } from '../src/index.js';

// Serialization only: read_csv binds against the named file, which does not
// exist in the fixture database.
describe('loadCSV', () => {
  it('accepts query options', () => {
    const base = {
      select: ['colA', 'colB'],
      where: 'colX > 5'
    };
    expect(loadCSV('table', 'data.csv', base).toString()).toBe(
      'CREATE TABLE IF NOT EXISTS "table" AS SELECT colA, colB FROM read_csv(\'data.csv\', auto_detect=TRUE, sample_size=-1) WHERE colX > 5'
    );

    const ext = {
      ...base,
      view: true,
      replace: true
    };
    expect(loadCSV('table', 'data.csv', ext).toString()).toBe(
      'CREATE OR REPLACE VIEW "table" AS SELECT colA, colB FROM read_csv(\'data.csv\', auto_detect=TRUE, sample_size=-1) WHERE colX > 5'
    );
  });

  it('accepts DuckDB options', () => {
    const opt = {
      auto_detect: false,
      all_varchar: true,
      columns: {line: 'VARCHAR'},
      force_not_null: ['line'],
      new_line: '\\n',
      header: false,
      skip: 2
    };
    expect(loadCSV('table', 'data.csv', opt).toString()).toBe(
      'CREATE TABLE IF NOT EXISTS "table" AS SELECT * FROM read_csv(\'data.csv\', auto_detect=FALSE, sample_size=-1, all_varchar=TRUE, columns={\'line\': \'VARCHAR\'}, force_not_null=[\'line\'], new_line=\'\\n\', header=FALSE, skip=2)'
    );
  });

  // read_csv binds only if the file exists, hence the on-disk fixture
  // on Windows the URL pathname is /C:/..., which DuckDB rejects
  const file = decodeURIComponent(
    new URL("data/john's data.csv", import.meta.url).pathname
  ).replace(/^\/(?=[A-Za-z]:)/, '');
  const quoted = file.replaceAll("'", "''");

  it('escapes single quotes in file paths', async () => {
    await expect(loadCSV('data', file)).toBeValidQuery(
      `CREATE TABLE IF NOT EXISTS "data" AS SELECT * FROM read_csv('${quoted}', auto_detect=TRUE, sample_size=-1)`
    );
  });

  it('escapes single quotes in string options', async () => {
    await expect(loadCSV('data', file, { quote: "'" })).toBeValidQuery(
      `CREATE TABLE IF NOT EXISTS "data" AS SELECT * FROM read_csv('${quoted}', auto_detect=TRUE, sample_size=-1, quote='''')`
    );
  });
});

describe('loadObjects', () => {
  it('supports list-valued fields', async () => {
    const query = loadObjects('posts', [
      { id: 1, tags: [3, 5] },
      { id: 2, tags: [] }
    ]);
    await expect(query).toBeValidQuery(
      'CREATE TABLE IF NOT EXISTS "posts" AS (SELECT 1 AS "id", [3, 5] AS "tags") UNION ALL (SELECT 2 AS "id", [] AS "tags")'
    );
  });

  it('supports struct-valued fields', async () => {
    const query = loadObjects('events', [
      { id: 1, pos: { x: 140.2, y: 22.8 } }
    ]);
    await expect(query).toBeValidQuery(
      'CREATE TABLE IF NOT EXISTS "events" AS (SELECT 1 AS "id", {\'x\': 140.2, \'y\': 22.8} AS "pos")'
    );
  });

  it('escapes double quotes in column names', async () => {
    const query = loadObjects('responses', [{ 'rating ("1-5")': 4 }]);
    await expect(query).toBeValidQuery(
      'CREATE TABLE IF NOT EXISTS "responses" AS (SELECT 4 AS "rating (""1-5"")")'
    );
  });
});
