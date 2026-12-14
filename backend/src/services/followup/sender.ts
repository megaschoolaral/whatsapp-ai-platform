import { logger } from '../../logger.js';
import { prisma } from '../../prisma.js';
import { getSession } from '../whatsapp/manager.js';
import { sendHumanLikeText } from '../whatsapp/outbound.js';
import { appendMessage } from '../conversations/store.js';
import { emitToTenant } from '../realtime/socketRooms.js';
import { appointmentInstant } from '../reminders/time.js';

/** A client counts as booked until this long after the appointment: no "you didn't book" right after a visit. */
const BOOKED_GRACE_MS = 24 * 3_600_000;

async function hasBooked(tenantId: string, conversationId: string, timezone: string): Promise<boolean> {
  const bookings = await prisma.booking.findMany({ where: { tenantId, conversationId } });
  return bookings.some((b) => appointmentInstant(b.date, b.time, timezone).getTime() > Date.now() - BOOKED_GRACE_MS);
}

export async function sendFollowup(
  tenantId: string,
  conversationId: string,
  jid: string,
  stage: '1h' | '12h',
): Promise<void> {
  const conversation = await prisma.conversation.findFirst({ where: { id: conversationId, tenantId } });
  if (!conversation || conversation.status === 'resolved' || conversation.status === 'human_active') {
    return; // conversation moved on, nothing to do
  }

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, timezone: true } });
  if (tenant?.status !== 'active') return; // suspended / not set up — don't message customers
  if (await hasBooked(tenantId, conversationId, tenant.timezone ?? 'Asia/Almaty')) return;

  const settings = await prisma.tenantFollowupSettings.findUnique({ where: { tenantId } });
  if (!settings || !settings.enabled) return;

  const text = stage === '1h' ? settings.message1Text : settings.message2Text;
  if (!text?.trim()) return;

  const session = getSession(tenantId);
  if (!session || session.status !== 'connected') {
    logger.warn({ tenantId, conversationId, stage }, '[followup] no live whatsapp session, skipping');
    return;
  }

  const result = await sendHumanLikeText({ tenantId, sock: session.sock, jid, text });
  if (!result.sent) {
    logger.warn({ tenantId, conversationId, stage, reason: result.reason }, '[followup] send blocked');
    return;
  }

  await appendMessage({
    tenantId,
    conversationId,
    direction: 'outgoing',
    sentBy: 'system_followup',
    content: text,
  });
  emitToTenant(tenantId, 'message:new', {
    conversationId,
    direction: 'outgoing',
    sentBy: 'system_followup',
    content: text,
  });
}
