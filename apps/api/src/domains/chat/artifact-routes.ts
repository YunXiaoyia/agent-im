import { FastifyInstance } from 'fastify';
import { createArtifactVersion, getArtifactForThread } from '../../services/artifacts';
import { createAuditLog } from '../../services/audit-log';
import { assertThreadMember } from '../../services/thread-access';

export async function artifactRoutes(app: FastifyInstance) {
  app.get('/:threadId/artifacts/:artifactId', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const userId = (request as any).user.userId;
    const { threadId, artifactId } = request.params as any;

    const access = await assertThreadMember(threadId, userId);
    if (!access.ok) {
      return reply.status(access.statusCode).send({ error: access.error });
    }

    const artifact = await getArtifactForThread(artifactId, threadId);
    if (!artifact) {
      return reply.status(404).send({ error: 'Artifact not found' });
    }

    return reply.send({ artifact });
  });

  app.post('/:threadId/artifacts/:artifactId/versions', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { threadId, artifactId } = request.params as any;
    const { title, content, contentType, metadata } = request.body as any;

    const access = await assertThreadMember(threadId, actorId);
    if (!access.ok) {
      await createAuditLog({
        actorId,
        action: 'artifact.version.create',
        targetType: 'ARTIFACT',
        targetId: artifactId,
        threadId,
        success: false,
        metadata: { reason: access.error },
      });
      return reply.status(access.statusCode).send({ error: access.error });
    }

    if (typeof content !== 'string' || content.trim().length === 0) {
      return reply.status(400).send({ error: 'Artifact content is required' });
    }

    const artifact = await createArtifactVersion({
      artifactId,
      threadId,
      actorId,
      title: typeof title === 'string' ? title : undefined,
      content,
      contentType: typeof contentType === 'string' ? contentType : undefined,
      metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : null,
    });

    if (!artifact) {
      return reply.status(404).send({ error: 'Artifact not found' });
    }

    await createAuditLog({
      actorId,
      action: 'artifact.version.create',
      targetType: 'ARTIFACT',
      targetId: artifactId,
      threadId,
      metadata: {
        version: artifact.latestVersion.version,
        contentType: artifact.latestVersion.contentType,
      },
    });

    return reply.status(201).send({ artifact });
  });
}
