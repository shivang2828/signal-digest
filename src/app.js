const express = require('express');
const authenticate = require('./middleware/authenticate');
const healthRoutes = require('./routes/health.routes');
const signalRoutes = require('./routes/signal.routes');
const digestRoutes = require('./routes/digest.routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

// Builds the Express app without starting it, so tests can use it with Supertest.
function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Check the key before parsing the body, so callers without a valid key
  // get 401 and cannot make the server parse anything.
  app.use(['/signals', '/digest'], authenticate);
  // A size limit stops someone from sending a huge body to use up memory.
  app.use(express.json({ limit: '100kb' }));

  // /health stays public so Docker and load balancers can check it without a key.
  app.use('/health', healthRoutes);
  app.use('/signals', signalRoutes);
  app.use('/digest', digestRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
