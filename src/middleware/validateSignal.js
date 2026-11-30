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

  if (body.occurredAt === undefined) {
    signal.occurredAt = new Date();
  } else {
    const date = typeof body.occurredAt === 'string' ? new Date(body.occurredAt) : null;
    if (!date || Number.isNaN(date.getTime())) throw new AppError(400, 'occurredAt must be an ISO date');
    signal.occurredAt = date;
  }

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
