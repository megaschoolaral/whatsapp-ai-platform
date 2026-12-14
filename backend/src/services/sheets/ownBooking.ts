import { logger } from '../../logger.js';
import { prisma } from '../../prisma.js';
import { appointmentInstant } from '../reminders/time.js';
import { readSlotPeople } from './read.js';
import { sameClient } from './sameClient.js';

/**
 * The appointment this chat already holds: the newest upcoming booking whose sheet row is still the client's
 * (a manager may have cleared or reused it). `null` also when it cannot be checked: the reply must still go out.
 */
export async function findOwnBooking(
  tenantId: string,
  conversationId: string,
  timezone: string,
): Promise<{ date: string; time: string } | null> {
  try {
    const bookings = await prisma.booking.findMany({
      where: { tenantId, conversationId },
      orderBy: { createdAt: 'desc' },
    });
    for (const b of bookings) {
      if (appointmentInstant(b.date, b.time, timezone).getTime() <= Date.now()) continue;
      const cell = await readSlotPeople(tenantId, b.date, b.time);
      if (cell && sameClient(b, cell)) return { date: b.date, time: b.time };
    }
  } catch (err) {
    logger.error({ err, tenantId }, 'sheets: could not look up the own booking');
  }
  return null;
}
