const http = require('http');
const { buildApp } = require('./app');

async function start() {
  try {
  const { app, db, stopConfigWatcher } = await buildApp();
    const port = Number(process.env.PORT || 3000);
    const server = http.createServer(app);

    server.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });

    const shutdown = async () => {
      console.log('Shutting down gracefully...');
      server.close();
      if (typeof stopConfigWatcher === 'function') {
        stopConfigWatcher();
      }
      await db.destroy();
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    console.error('Failed to start application:', error);
    process.exit(1);
  }
}

start();
