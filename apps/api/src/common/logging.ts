import { randomUUID } from 'node:crypto';
import type { LoggerService, LogLevel } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const LEVELS: LogLevel[] = ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'];

/** LOG_LEVEL (verbose, debug, log, warn, error or fatal; default log) sets the lowest level written. */
export function loadLogLevel(env: NodeJS.ProcessEnv = process.env): LogLevel {
  const level = (env.LOG_LEVEL ?? 'log') as LogLevel;
  if (!LEVELS.includes(level)) throw new Error(`LOG_LEVEL must be one of ${LEVELS.join(', ')}.`);
  return level;
}

export type LogWriter = (line: string, level: LogLevel) => void;

const defaultWriter: LogWriter = (line, level) => {
  if (level === 'error' || level === 'fatal' || level === 'warn') process.stderr.write(line + '\n');
  else process.stdout.write(line + '\n');
};

/** Writes one JSON object per line, so a hosting platform's log search can filter by field. */
export class JsonLogger implements LoggerService {
  private readonly minIndex: number;

  constructor(
    minLevel: LogLevel = 'log',
    private readonly write: LogWriter = defaultWriter,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.minIndex = LEVELS.indexOf(minLevel);
  }

  log(message: unknown, ...rest: unknown[]) {
    this.emit('log', message, rest);
  }
  error(message: unknown, ...rest: unknown[]) {
    this.emit('error', message, rest);
  }
  warn(message: unknown, ...rest: unknown[]) {
    this.emit('warn', message, rest);
  }
  debug(message: unknown, ...rest: unknown[]) {
    this.emit('debug', message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]) {
    this.emit('verbose', message, rest);
  }
  fatal(message: unknown, ...rest: unknown[]) {
    this.emit('fatal', message, rest);
  }

  private emit(level: LogLevel, message: unknown, rest: unknown[]) {
    if (LEVELS.indexOf(level) < this.minIndex) return;
    // Nest passes the context (class name) last, and for errors a stack before it.
    const params = [...rest];
    const context = typeof params[params.length - 1] === 'string' ? (params.pop() as string) : undefined;
    const entry: Record<string, unknown> = { time: this.now().toISOString(), level };
    if (context) entry.context = context;
    if (message !== null && typeof message === 'object' && !(message instanceof Error)) Object.assign(entry, message);
    else entry.msg = message instanceof Error ? message.message : String(message);
    const stack = message instanceof Error ? message.stack : params.find((p) => typeof p === 'string');
    if (stack) entry.stack = stack;
    this.write(JSON.stringify(entry), level);
  }
}

const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Gives every request an id (a safe incoming X-Request-Id or a new UUID), returns it in the response
 * header and logs one line per finished request: method, path without the query, status and duration.
 */
export function requestLogger(logger: LoggerService, now: () => number = () => performance.now()) {
  return (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = id;
    res.setHeader('X-Request-Id', id);
    const start = now();
    res.on('finish', () => {
      const entry = {
        msg: 'request',
        requestId: id,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Math.round(now() - start),
      };
      if (res.statusCode >= 500) logger.error(entry, 'HTTP');
      else if (res.statusCode >= 400) logger.warn(entry, 'HTTP');
      else logger.log(entry, 'HTTP');
    });
    next();
  };
}
