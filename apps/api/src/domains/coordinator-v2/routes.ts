import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CoordinatorV2ErrorResponse } from '@agent-im/shared';
import { getCoordinatorV2ProviderHealth, listCoordinatorV2Providers, selectCoordinatorV2Providers } from '../../services/coordinator-v2/provider-policy';

export async function registerCoordinatorV2Routes(app: FastifyInstance) {
  app.get('/health', async () => ({
    ok: true,
    service: 'coordinator-v2',
  }));

  app.post('/runs', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const parsed = createRunSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendCoordinatorV2Error(reply, 400, {
        code: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Invalid request',
      });
    }

    const selection = selectCoordinatorV2Providers({
      providers: parsed.data.providers,
      allowFallback: parsed.data.allowFallback,
    });

    return reply.status(501).send({
      error: {
        code: 'NOT_IMPLEMENTED',
        message: 'Coordinator V2 run creation service is not implemented until US1',
      },
      preview: {
        question: parsed.data.question,
        backend: parsed.data.backend ?? 'mock',
        providers: selection.requestedProviders,
      },
    });
  });

  app.get('/providers', { preHandler: [(app as any).authenticate] }, async () => ({
    providers: listCoordinatorV2Providers(),
  }));

  app.get('/providers/:provider/health', { preHandler: [(app as any).authenticate] }, async (request) => {
    const { provider } = request.params as { provider: string };
    const { model } = request.query as { model?: string };
    return { health: getCoordinatorV2ProviderHealth(provider, model) };
  });
}

const createRunSchema = z.object({
  question: z.string().min(1),
  providers: z.array(z.string().min(1)).optional(),
  backend: z.enum(['mock', 'hermes']).optional(),
  allowFallback: z.boolean().optional(),
  interactive: z.boolean().optional(),
  idempotencyKey: z.string().min(1).optional(),
  timeoutMs: z.number().int().positive().optional(),
});

export function sendCoordinatorV2Error(
  reply: { status: (statusCode: number) => { send: (payload: unknown) => unknown } },
  statusCode: number,
  error: CoordinatorV2ErrorResponse
) {
  return reply.status(statusCode).send({ error });
}
