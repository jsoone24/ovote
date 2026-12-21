import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { parseAgenda } from '@ovote/shared';
import type { Agenda } from '@ovote/shared';
import { missingAgenda, type ChainGateway } from '../services/chain.js';
import type { AgendaSigner } from '../services/signer.js';
import type { VoterRegistry } from '../services/voters.js';
import { requireRole, requireSession } from '../middleware/auth.js';
import type { OtpService, SessionService } from '../services/otp.js';

const CreateAgendaBody = z
  .object({
    title: z.string().min(1),
    description: z.string().default(''),
    openAt: z.string().datetime({ offset: true }),
    closeAt: z.string().datetime({ offset: true }),
    options: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).min(2),
    key: z.object({
      groupPk: z.string(),
      threshold: z.number().int().positive(),
      n: z.number().int().positive(),
      trustees: z.array(z.object({ index: z.number().int().positive(), pk: z.string() })),
    }),
  })
  .strict();

const EligibilityBody = z.object({ emails: z.array(z.string().email()).min(1) }).strict();

export interface AgendaRoutesDeps {
  chain: ChainGateway;
  signer: AgendaSigner;
  registry: VoterRegistry;
  sessions: SessionService;
  otp: OtpService;
}

export function agendaRoutes(deps: AgendaRoutesDeps) {
  return async (app: FastifyInstance) => {
    app.get('/agendas', async () => {
      return { agendas: await deps.chain.listAgendas() };
    });

    app.get<{ Params: { id: string } }>('/agendas/:id', async (req, reply) => {
      const agenda = await deps.chain.getAgenda(req.params.id).catch(missingAgenda);
      return agenda ?? reply.code(404).send({ error: 'agenda not found' });
    });

    app.post(
      '/agendas',
      { preHandler: [requireSession(deps.sessions, deps.registry), requireRole('admin')] },
      async (req, reply) => {
        const body = CreateAgendaBody.parse(req.body);
        if (Date.parse(body.closeAt) <= Date.parse(body.openAt) ||
            !body.title.trim() || body.options.some(o => !o.label.trim() || !o.id.trim()) ||
            new Set(body.options.map(o => o.id.trim())).size !== body.options.length ||
            new Set(body.options.map(o => o.label.trim())).size !== body.options.length) {
          return reply.code(400).send({ error: 'Check opening and closing times, title and distinct options.' });
        }
        const id = randomUUID();
        const { publicSpkiB64Url } = await deps.signer.getOrCreate(id);
        const agenda: Agenda = parseAgenda({
          id,
          title: body.title,
          description: body.description,
          status: 'draft',
          openAt: body.openAt,
          closeAt: body.closeAt,
          options: body.options,
          key: body.key,
          registrarBlindPk: publicSpkiB64Url,
          createdBy: req.voter!.id,
          createdAt: new Date().toISOString(),
        });
        await deps.chain.createAgenda(agenda);
        reply.code(201).send(agenda);
      },
    );

    app.post<{ Params: { id: string } }>(
      '/agendas/:id/open',
      { preHandler: [requireSession(deps.sessions, deps.registry), requireRole('admin')] },
      async (req, reply) => {
        if (deps.registry.listEligibility(req.params.id).length === 0) {
          return reply.code(409).send({ error: 'Add eligible voters before opening voting.' });
        }
        await deps.chain.openAgenda(req.params.id);
        reply.send({ status: 'open' });
      },
    );

    app.post<{ Params: { id: string } }>(
      '/agendas/:id/close',
      { preHandler: [requireSession(deps.sessions, deps.registry), requireRole('admin')] },
      async (req, reply) => {
        await deps.chain.closeAgenda(req.params.id);
        reply.send({ status: 'closed' });
      },
    );

    app.post<{ Params: { id: string } }>(
      '/agendas/:id/eligibility',
      { preHandler: [requireSession(deps.sessions, deps.registry), requireRole('admin')] },
      async (req, reply) => {
        const { emails } = EligibilityBody.parse(req.body);

        // Eligibility must be frozen before the agenda opens: a late-added
        // voter would otherwise be able to obtain a credential and cast a
        // ballot in an already-running election, which breaks the "who can
        // vote" auditor check.
        const agenda = await deps.chain.getAgenda(req.params.id).catch(missingAgenda);
        if (!agenda) return reply.code(404).send({ error: 'agenda not found' });
        if (agenda.status !== 'draft') {
          return reply.code(409).send({ error: 'eligibility can only be edited while agenda is draft' });
        }

        // `added` reports rows actually inserted, not emails iterated. Re-
        // submitting an email already on the roster is a no-op (INSERT OR
        // IGNORE) and must not inflate the response.
        const added = deps.registry.addRoster(req.params.id, emails);
        reply.send({ added });
      },
    );
  };
}
