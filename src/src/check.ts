import { prisma } from './db'

prisma.$queryRaw`SELECT version()`
  .then((r) => console.log(r))
  .finally(() => prisma.$disconnect())