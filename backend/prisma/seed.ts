import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (await prisma.user.count()) {
    console.log('Existing accounts left unchanged.');
    return;
  }
  const email = process.env.INITIAL_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_OWNER_PASSWORD;
  if (
    !email ||
    !email.includes('@') ||
    !password ||
    password.length < 14 ||
    Buffer.byteLength(password) > 72
  ) {
    throw new Error(
      'Supply INITIAL_OWNER_EMAIL and INITIAL_OWNER_PASSWORD (14+ characters, up to 72 bytes).'
    );
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(
    async (tx) => {
      if (await tx.user.count()) throw new Error('Already initialized');
      await tx.user.create({ data: { name: 'Studio Owner', email, passwordHash, role: 'OWNER' } });
    },
    { isolationLevel: 'Serializable' }
  );
  console.log('Created initial owner.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
