import { PrismaClient } from '@prisma/client';
import { logger } from './logger.js';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    // The database is remote (Railway). Interactive transactions (ticket + message + notification)
    // need several round trips, and Prisma's default 5s timeout expires on a slow or cold connection,
    // which surfaces as: "Transaction API error: Transaction not found" (P2028).
    transactionOptions: {
      maxWait: 10000, // max time to wait for a connection from the pool
      timeout: 30000 // max time the whole transaction may run
    },
    log:
      process.env.NODE_ENV === 'development'
        ? [
          { emit: 'event', level: 'query' },
          { emit: 'event', level: 'error' },
          { emit: 'event', level: 'warn' }
        ]
        : ['error']
  });

if (process.env.NODE_ENV === 'development') {
  prisma.$on('query', (e) => {
    logger.debug({ query: e.query, params: e.params, duration: `${e.duration}ms` }, 'Prisma Query');
  });
  prisma.$on('error', (e) => {
    logger.error(e, 'Prisma Error');
  });
  prisma.$on('warn', (e) => {
    logger.warn(e, 'Prisma Warning');
  });
}

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
