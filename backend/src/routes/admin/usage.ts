import { Router } from 'express';
import { prisma } from '../../prisma.js';
import { requireAuth, requireRole } from '../../auth/middleware.js';
import { warmupLimits } from '../../services/whatsapp/antiBan.js';

export const adminUsageRouter = Router();
adminUsageRouter.use(requireAuth, requireRole('super_admin'));

adminUsageRouter.get('/', async (req, res) => {
  const tenantId = (req.query.tenantId as string | undefined) ?? undefined;
  const since = new Date();
  since.setDate(since.getDate() - 30);

  const where = { createdAt: { gte: since }, ...(tenantId ? { tenantId } : {}) };
  const grouped = await prisma.aiUsageLog.groupBy({
    by: ['tenantId', 'category', 'modelId'],
    where,
    _sum: { estimatedCostUsd: true, inputTokens: true, outputTokens: true, durationSeconds: true },
    _count: { _all: true },
  });

  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true } });
  const nameById = new Map(tenants.map((t) => [t.id, t.name]));
  res.json(
    grouped.map((g) => ({
      tenantId: g.tenantId,
      tenantName: nameById.get(g.tenantId) ?? '?',
      category: g.category,
      modelId: g.modelId,
      cost: g._sum.estimatedCostUsd ?? 0,
      inputTokens: g._sum.inputTokens ?? 0,
      outputTokens: g._sum.outputTokens ?? 0,
      durationSeconds: g._sum.durationSeconds ?? 0,
      calls: g._count._all,
    })),
  );
});

adminUsageRouter.get('/messages', async (_req, res) => {
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [tenants, totalGroups, dayGroups, sessions] = await Promise.all([
    prisma.tenant.findMany({ select: { id: true, name: true, warmupStartedAt: true } }),
    prisma.message.groupBy({
      by: ['tenantId', 'sentBy'],
      where: { direction: 'outgoing' },
      _count: { _all: true },
    }),
    prisma.message.groupBy({
      by: ['tenantId'],
      where: { direction: 'outgoing', createdAt: { gte: since24h } },
      _count: { _all: true },
    }),
    prisma.whatsappSession.findMany({
      select: { tenantId: true, dailySendCount: true, hourlySendCount: true },
    }),
  ]);
  const sessionByTenant = new Map(sessions.map((s) => [s.tenantId, s]));
  const dayByTenant = new Map(dayGroups.map((g) => [g.tenantId, g._count._all]));

  const rows = tenants.map((t) => {
    const mine = totalGroups.filter((g) => g.tenantId === t.id);
    const total = mine.reduce((a, g) => a + g._count._all, 0);
    const ai = mine.filter((g) => g.sentBy === 'ai').reduce((a, g) => a + g._count._all, 0);
    const start = t.warmupStartedAt ?? new Date();
    const daysSince = Math.floor((Date.now() - start.getTime()) / (24 * 60 * 60 * 1000));
    const limits = warmupLimits(daysSince);
    const session = sessionByTenant.get(t.id);
    return {
      tenantId: t.id,
      tenantName: t.name,
      total,
      ai,
      operator: total - ai,
      last24h: dayByTenant.get(t.id) ?? 0,
      dailySendCount: session?.dailySendCount ?? 0,
      dailyLimit: limits.dailyHard,
      hourlySendCount: session?.hourlySendCount ?? 0,
      hourlyLimit: limits.hourlyHard,
    };
  });
  rows.sort((a, b) => b.total - a.total);
  res.json(rows);
});

adminUsageRouter.get('/audit-log', async (req, res) => {
  const tenantId = (req.query.tenantId as string | undefined) ?? undefined;
  const logs = await prisma.apiKeyAuditLog.findMany({
    where: tenantId ? { tenantId } : {},
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json(logs);
});
