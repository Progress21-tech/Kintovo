import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required for Kintovo persistence.");
  // Optional pool cap: serverless platforms, PgBouncer, and single-connection local servers
  // (such as `prisma dev`) need a small pool. node-postgres ignores Prisma's connection_limit URL option.
  const max = Number(process.env.DATABASE_POOL_MAX);
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, ...(Number.isInteger(max) && max > 0 ? { max } : {}) }),
    // Prisma's defaults (2 s to obtain a connection, 5 s for the whole interactive transaction)
    // are too tight for multi-step transactions such as agreement acceptance or milestone
    // approval when every query is a network round trip to Neon, or when a suspended Neon
    // compute is waking up. Exceeding them throws P2028 and the user sees the generic error
    // page even though nothing is wrong with the request. A transaction still commits or rolls
    // back atomically; only the ceiling changes.
    transactionOptions: {
      maxWait: positiveInt(process.env.DATABASE_TRANSACTION_MAX_WAIT_MS, 10_000),
      timeout: positiveInt(process.env.DATABASE_TRANSACTION_TIMEOUT_MS, 20_000),
    },
  });
}

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const db = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
