const mongoose = require('mongoose');
const { AppError } = require('./errorHandler');

const SLUG = /^[a-z][a-z0-9_-]{1,31}$/;
const STATUSES = ['pending', 'processed', 'duplicate', 'failed'];

// Rejects fields we do not know, so a typo or a smuggled userId is a 400.
function readFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(400, 'Expected a JSON object');
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new AppError(400, `Unknown fields: ${unknown.join(', ')}`);
  return value;
}

function readText(value, name, max, optional = false) {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new AppError(400, `${name} is required`);
  const text = value.trim();
  if (text.length > max) throw new AppError(400, `${name} must be at most ${max} characters`);
  return text;
}

function readSlug(value, name) {
  // Lowercase names such as "github" or "pull_request" keep digest groups consistent.
  if (typeof value !== 'string' || !SLUG.test(value)) {
    throw new AppError(400, `${name} must be 2-32 lowercase letters, digits, _ or -, starting with a letter`);
  }
  return value;
}

// ISO 8601 with a time zone, for example 2030-05-20T10:00:00Z or
// 2030-05-20T15:30:00+05:30. Without a zone the same text means different
// moments on different servers, and the dedupe groups by UTC day.
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

function readTimestamp(value) {
  const match = typeof value === 'string' && TIMESTAMP.exec(value);
  if (!match) throw new AppError(400, 'occurredAt must be an ISO timestamp with a time zone');
  // JavaScript turns 2030-02-31 into 3 March, so check the calendar date exists.
  const [, year, month, day] = match.map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) {
    throw new AppError(400, 'occurredAt is not a real date');
  }
  return new Date(value);
}

function validateSignal(req, _res, next) {
  const body = readFields(req.body, ['source', 'type', 'title', 'body', 'url', 'externalId', 'occurredAt']);
  const signal = {
    source: readSlug(body.source, 'source'),
    type: readSlug(body.type, 'type'),
    title: readText(body.title, 'title', 200),
    body: readText(body.body, 'body', 2000, true) || '',
  };

  const url = readText(body.url, 'url', 500, true);
  if (url !== undefined) {
    if (!/^https?:\/\/\S+$/.test(url)) throw new AppError(400, 'url must start with http:// or https://');
    signal.url = url;
  }
  const externalId = readText(body.externalId, 'externalId', 200, true);
  if (externalId !== undefined) signal.externalId = externalId;

  signal.occurredAt = body.occurredAt === undefined ? new Date() : readTimestamp(body.occurredAt);

  req.validated = signal;
  next();
}

function validateListQuery(req, _res, next) {
  const { status, limit } = readFields(req.query, ['status', 'limit']);
  const query = { limit: 20 };
  if (status !== undefined) {
    if (!STATUSES.includes(status)) throw new AppError(400, `status must be one of: ${STATUSES.join(', ')}`);
    query.status = status;
  }
  if (limit !== undefined) {
    const number = Number(limit);
    if (!Number.isInteger(number) || number < 1 || number > 100) {
      throw new AppError(400, 'limit must be a whole number from 1 to 100');
    }
    query.limit = number;
  }
  req.validated = query;
  next();
}

function validateId(req, _res, next) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid signal id');
  next();
}

module.exports = { validateSignal, validateListQuery, validateId };
