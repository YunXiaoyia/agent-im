import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CoordinatorV2ErrorResponse } from '@agent-im/shared';
import { getCoordinatorV2ProviderHealth, listCoordinatorV2Providers } from '../../services/coordinator-v2/provider-policy';
import {
  continueCoordinatorRunV2,
  createCoordinatorRunV2,
  getCoordinatorRunV2Status,
  getCoordinatorRunV2Report,
  listCoordinatorRunV2Logs,
  answerHumanGateV2,
  cancelCoordinatorRunV2,
} from '../../services/coordinator-v2/coordinator-v2-service';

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

    try {
      const result = await createCoordinatorRunV2({
        ...parsed.data,
        createdById: (request as any).user?.userId ?? null,
      });
      return reply.status(result.created ? 201 : 200).send(result);
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.get('/runs/:runId', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    try {
      const { runId } = request.params as { runId: string };
      return reply.send({ run: await getCoordinatorRunV2Status(runId) });
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.post('/runs/:runId/continue', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const parsed = continueRunSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendCoordinatorV2Error(reply, 400, {
        code: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Invalid request',
      });
    }

    try {
      const { runId } = request.params as { runId: string };
      return reply.send(await continueCoordinatorRunV2(runId, parsed.data));
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.get('/runs/:runId/logs', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    try {
      const { runId } = request.params as { runId: string };
      const query = logsQuerySchema.parse(request.query ?? {});
      return reply.send({ runId, logs: await listCoordinatorRunV2Logs(runId, query) });
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.get('/runs/:runId/report', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    try {
      const { runId } = request.params as { runId: string };
      return reply.send({ report: await getCoordinatorRunV2Report(runId) });
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.post('/runs/:runId/gates/:gateId/answer', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const parsed = answerGateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendCoordinatorV2Error(reply, 400, {
        code: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Invalid request',
      });
    }

    try {
      const { runId, gateId } = request.params as { runId: string; gateId: string };
      return reply.send(
        await answerHumanGateV2(runId, gateId, {
          text: parsed.data.text,
          answeredById: (request as any).user?.userId ?? null,
        })
      );
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
  });

  app.post('/runs/:runId/cancel', { preHandler: [(app as any).authenticate] }, async (request, reply) => {
    const parsed = cancelRunSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendCoordinatorV2Error(reply, 400, {
        code: 'INVALID_REQUEST',
        message: parsed.error.issues[0]?.message || 'Invalid request',
      });
    }

    try {
      const { runId } = request.params as { runId: string };
      return reply.send({
        run: await cancelCoordinatorRunV2(runId, {
          reason: parsed.data.reason,
          canceledById: (request as any).user?.userId ?? null,
        }),
      });
    } catch (error) {
      return sendUnknownCoordinatorV2Error(reply, error);
    }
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
  mockScenario: z.enum(['success', 'backend-unavailable', 'timeout', 'partial-failure', 'conflict', 'gate', 'long-running']).optional(),
});

const continueRunSchema = z.object({
  text: z.string().min(1),
  interactive: z.boolean().optional(),
});

const answerGateSchema = z.object({
  text: z.string().min(1),
});

const cancelRunSchema = z.object({
  reason: z.string().min(1).optional(),
});

const logsQuerySchema = z.object({
  tail: z.coerce.number().int().positive().max(1000).optional(),
  level: z.enum(['DEBUG', 'INFO', 'WARN', 'ERROR']).optional(),
});

export function sendCoordinatorV2Error(
  reply: { status: (statusCode: number) => { send: (payload: unknown) => unknown } },
  statusCode: number,
  error: CoordinatorV2ErrorResponse
) {
  return reply.status(statusCode).send({ error });
}

function sendUnknownCoordinatorV2Error(
  reply: { status: (statusCode: number) => { send: (payload: unknown) => unknown } },
  error: unknown
) {
  const err = error as Error & { code?: string; statusCode?: number };
  return sendCoordinatorV2Error(reply, err.statusCode ?? 500, {
    code: err.code ?? 'INTERNAL_ERROR',
    message: err.message || 'Coordinator V2 request failed',
  });
}
