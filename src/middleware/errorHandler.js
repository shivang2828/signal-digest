// An error we throw on purpose, with the HTTP status the client should see.
class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function notFound(req, _res, next) {
  // req.path, not req.originalUrl, so query strings are never echoed back.
  next(new AppError(404, `Route not found: ${req.method} ${req.path}`));
}

// Express 5 sends errors thrown in async handlers here, so routes need no try/catch.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { message: 'Request body is not valid JSON' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { message: 'Request body is too large' } });
  }
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ error: { message: err.message } });
  }
  // Mongoose checks are a second line of defence behind our validators.
  // Name the fields, never their values.
  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: { message: 'Validation failed', fields: Object.keys(err.errors) } });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ error: { message: `Invalid value for ${err.path}` } });
  }

  // Driver messages and stacks can contain signal content, so log only where it failed.
  console.error('Unexpected request error', { method: req.method, path: req.path, status: 500 });
  return res.status(500).json({ error: { message: 'Internal server error' } });
}

module.exports = { AppError, notFound, errorHandler };
