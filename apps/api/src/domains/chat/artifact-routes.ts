import { FastifyInstance } from 'fastify';
import {
  ArtifactDeploymentRequestError,
  createArtifactVersion,
  deployArtifactVersion,
  getArtifactDeploymentContent,
  getArtifactForThread,
} from '../../services/artifacts';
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

  app.post('/:threadId/artifacts/:artifactId/deployments', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const actorId = (request as any).user.userId;
    const { threadId, artifactId } = request.params as any;
    const { versionId, forceFailure, metadata } = request.body as any;

    const access = await assertThreadMember(threadId, actorId);
    if (!access.ok) {
      await createAuditLog({
        actorId,
        action: 'artifact.deployment.create',
        targetType: 'ARTIFACT',
        targetId: artifactId,
        threadId,
        success: false,
        metadata: { reason: access.error },
      });
      return reply.status(access.statusCode).send({ error: access.error });
    }

    try {
      const result = await deployArtifactVersion({
        artifactId,
        threadId,
        actorId,
        versionId: typeof versionId === 'string' ? versionId : undefined,
        forceFailure: forceFailure === true,
        metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : null,
      });

      if (!result) {
        await createAuditLog({
          actorId,
          action: 'artifact.deployment.create',
          targetType: 'ARTIFACT',
          targetId: artifactId,
          threadId,
          success: false,
          metadata: { reason: 'Artifact not found' },
        });
        return reply.status(404).send({ error: 'Artifact not found' });
      }

      await createAuditLog({
        actorId,
        action: 'artifact.deployment.create',
        targetType: 'ARTIFACT_DEPLOYMENT',
        targetId: result.deployment.id,
        threadId,
        success: result.deployment.status === 'SUCCEEDED',
        metadata: {
          artifactId,
          versionId: result.deployment.versionId,
          status: result.deployment.status,
          previewUrl: result.deployment.previewUrl,
          publishedUrl: result.deployment.publishedUrl,
          errorMessage: result.deployment.errorMessage,
        },
      });

      return reply.status(201).send(result);
    } catch (err: any) {
      const statusCode = err instanceof ArtifactDeploymentRequestError ? err.statusCode : 500;
      await createAuditLog({
        actorId,
        action: 'artifact.deployment.create',
        targetType: 'ARTIFACT',
        targetId: artifactId,
        threadId,
        success: false,
        metadata: { reason: err.message || 'Artifact deployment failed' },
      });
      return reply.status(statusCode).send({ error: err.message || 'Artifact deployment failed' });
    }
  });

  app.get(
    '/:threadId/artifacts/:artifactId/deployments/:deploymentId/:channel',
    { preHandler: [(app as any).authenticate] },
    async (request, reply) => {
      const actorId = (request as any).user.userId;
      const { threadId, artifactId, deploymentId, channel } = request.params as any;

      const access = await assertThreadMember(threadId, actorId);
      if (!access.ok) {
        return reply.status(access.statusCode).send({ error: access.error });
      }

      if (channel !== 'preview' && channel !== 'published') {
        return reply.status(404).send({ error: 'Deployment endpoint not found' });
      }

      const result = await getArtifactDeploymentContent({ threadId, artifactId, deploymentId });
      if (!result) {
        return reply.status(404).send({ error: 'Artifact deployment not found' });
      }

      if (result.deployment.status !== 'SUCCEEDED') {
        return reply.status(409).send({
          error: 'Artifact deployment is not published',
          status: result.deployment.status,
          errorMessage: result.deployment.errorMessage,
        });
      }

      return reply
        .header('content-type', `${result.contentType}; charset=utf-8`)
        .header('x-agent-im-artifact-title', encodeURIComponent(result.title))
        .send(result.content);
    }
  );
}
