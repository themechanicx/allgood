import 'dotenv/config';
import pino from 'pino';
import { startServer } from './bootstrap.js';

const logger = pino({ level: 'info' });

startServer({ logger }).catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
