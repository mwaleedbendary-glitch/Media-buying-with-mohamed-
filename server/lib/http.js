import { ZodError } from 'zod';
import { EconomicsError } from '../engines/economics.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`);

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof EconomicsError) {
    return res.status(400).json({ error: err.message, details: [{ field: err.field, message: err.message }] });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }
  if (err?.message?.includes('constraint failed')) {
    return res.status(400).json({ error: 'Value violates a database constraint', details: [{ message: err.message }] });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}
