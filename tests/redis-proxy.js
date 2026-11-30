const net = require('node:net');
const { once } = require('node:events');

async function startRedisProxy(redisUrl) {
  const target = new URL(redisUrl);
  const sockets = new Set();
  let online = true;

  // Cut only the test application's Redis connections. The real Redis server
  // can remain running for other projects and retain its data.
  const server = net.createServer(client => {
    if (!online) {
      client.destroy();
      return;
    }
    const upstream = net.connect(Number(target.port) || 6379, target.hostname.replace(/^\[|\]$/g, ''));
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.once('close', () => sockets.delete(socket));
    }
    upstream.once('close', () => client.destroy());
    client.once('close', () => upstream.destroy());
    client.pipe(upstream).pipe(client);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = new URL(target);
  address.hostname = '127.0.0.1';
  address.port = server.address().port;
  function disconnect() {
    online = false;
    for (const socket of sockets) socket.destroy();
  }
  return {
    url: address.toString(),
    disconnect,
    reconnect() { online = true; },
    async close() {
      disconnect();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

module.exports = { startRedisProxy };
