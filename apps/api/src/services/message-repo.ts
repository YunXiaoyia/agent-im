import { prisma } from '../prisma';

export async function findMessageIdByRequestKey(threadId: string, senderId: string, requestKey: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM messages
    WHERE threadId = ${threadId}
      AND senderId = ${senderId}
      AND requestKey = ${requestKey}
    LIMIT 1
  `;
  return rows[0]?.id ?? null;
}

export async function insertMessageWithRequestKey(input: {
  id: string;
  threadId: string;
  senderId: string;
  type: string;
  content: string;
  mentions: string | null;
  requestKey: string;
}): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO messages (id, threadId, senderId, type, content, mentions, requestKey, createdAt)
    VALUES (
      ${input.id},
      ${input.threadId},
      ${input.senderId},
      ${input.type},
      ${input.content},
      ${input.mentions},
      ${input.requestKey},
      ${new Date()}
    )
  `;
}

export async function getMessageWithSenderById(messageId: string) {
  return prisma.message.findUnique({
    where: { id: messageId },
    include: { sender: true },
  });
}
