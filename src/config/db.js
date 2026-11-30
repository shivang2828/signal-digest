const mongoose = require('mongoose');
const config = require('./index');

async function connectMongo() {
  // Fail fast at startup if MongoDB is unreachable instead of hanging.
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
}

async function disconnectMongo() {
  await mongoose.disconnect();
}

module.exports = { connectMongo, disconnectMongo };
