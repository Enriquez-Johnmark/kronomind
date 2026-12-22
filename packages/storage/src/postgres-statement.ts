import type pg from 'pg';

/** A pool or one of its clients: what a Postgres statement runs on. */
export type PostgresQueryable = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>;

/**
 * A statement written with `@name` parameters, as the SQLite store writes them, turned into the
 * `$1` form Postgres reads. Its name makes node-postgres prepare it once per connection.
 */
export type PostgresStatement = {
  readonly name: string;
  readonly text: string;
  /** The parameter of each `$n`, in order. A name used twice is one parameter. */
  readonly parameterNames: readonly string[];
};

/** A parameter name in a statement's text. */
const PARAMETER = /@([A-Za-z][A-Za-z0-9]*)/gu;

/** Turns SQL written with `@name` parameters into a named Postgres statement. */
export function postgresStatement(name: string, sql: string): PostgresStatement {
  const parameterNames: string[] = [];
  const text = sql.replace(PARAMETER, (_whole, parameter: string) => {
    let index = parameterNames.indexOf(parameter);
    if (index === -1) index = parameterNames.push(parameter) - 1;
    return `$${index + 1}`;
  });
  return { name, text, parameterNames };
}

/**
 * The values of a statement's parameters, in order. Throws when one the text names is not given,
 * so that a missing one is never sent as null.
 */
function toParameterList(statement: PostgresStatement, values: Readonly<Record<string, unknown>>): unknown[] {
  return statement.parameterNames.map((parameter) => {
    if (!Object.hasOwn(values, parameter)) {
      throw new Error(`The statement ${statement.name} needs the parameter ${parameter}.`);
    }
    return values[parameter];
  });
}

/**
 * Runs a statement with its parameters given by name and returns its rows.
 */
export async function queryRows<Row extends pg.QueryResultRow>(
  db: PostgresQueryable,
  statement: PostgresStatement,
  values: Readonly<Record<string, unknown>> = {},
): Promise<Row[]> {
  const parameters = toParameterList(statement, values);
  const result = await db.query<Row>({ name: statement.name, text: statement.text, values: parameters });
  return result.rows;
}

/** Runs a statement and returns how many rows it changed. */
export async function runStatement(
  db: PostgresQueryable,
  statement: PostgresStatement,
  values: Readonly<Record<string, unknown>> = {},
): Promise<number> {
  const parameters = toParameterList(statement, values);
  const result = await db.query({ name: statement.name, text: statement.text, values: parameters });
  return result.rowCount ?? 0;
}

/** A vector in the text form pgvector reads, for a parameter cast with `::vector`. */
export function toVectorText(vector: Float32Array): string {
  return `[${Array.from(vector).join(',')}]`;
}
