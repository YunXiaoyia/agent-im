import { prisma } from '../prisma';

export async function getThreadWithMembers(threadId: string) {
  return prisma.thread.findUnique({
    where: { id: threadId },
    include: {
      members: {
        include: { user: true },
      },
    },
  });
}

export async function assertThreadMember(threadId: string, userId: string) {
  const thread = await getThreadWithMembers(threadId);

  if (!thread) {
    return {
      ok: false as const,
      statusCode: 404,
      error: 'Thread not found',
      thread: null,
    };
  }

  const isMember = thread.members.some((member) => member.userId === userId);
  if (!isMember) {
    return {
      ok: false as const,
      statusCode: 403,
      error: 'Not a member of this thread',
      thread,
    };
  }

  return {
    ok: true as const,
    thread,
  };
}
