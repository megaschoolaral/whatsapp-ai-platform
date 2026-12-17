import { prisma } from '../../prisma.js';
import { reminderJobName, reminderQueue } from '../../queues/index.js';
import type { Lang } from '../sheets/language.js';
import { lastDigits } from '../sheets/sameClient.js';
import { getSheetsSettings } from '../sheets/settings.js';
import { appointmentInstant, reminderDelays } from './time.js';

/**
 * Saves the booking the AI just made and queues its reminders (10 h and 1 h before).
 * The booking is always saved (follow-ups must know the client has booked); jobs are queued only when the tenant
 * has reminders on and the stage is still in the future. Does nothing when the chat is not this tenant's.
 */
export async function scheduleBookingReminders(args: {
  tenantId: string;
  conversationId: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  lang: Lang;
}): Promise<void> {
  const { tenantId, conversationId, date, time, name, phone, lang } = args;
  const conversation = await prisma.conversation.findFirst({ where: { id: conversationId, tenantId } });
  if (!conversation) return;

  // A new booking replaces the same client's earlier one (as in the sheet). Left in place, the old row would send
  // its own reminders, twice over when the client returns to the same time. Its queued jobs then find no booking.
  const earlier = await prisma.booking.findMany({ where: { tenantId, conversationId } });
  // Same client, same time (the AI confirmed a row it already held): keep the booking and its queued reminders.
  if (earlier.some((b) => lastDigits(b.phone) === lastDigits(phone) && b.date === date && b.time === time)) return;
  const replaced = earlier.filter((b) => lastDigits(b.phone) === lastDigits(phone)).map((b) => b.id);
  if (replaced.length) await prisma.booking.deleteMany({ where: { tenantId, id: { in: replaced } } });

  const booking = await prisma.booking.create({
    data: { tenantId, conversationId, jid: conversation.contactIdentifier, date, time, name, phone, lang },
  });

  const settings = await getSheetsSettings(tenantId);
  if (!settings.remindersEnabled) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
  const delays = reminderDelays(appointmentInstant(date, time, tenant?.timezone ?? 'Asia/Almaty'), new Date());
  for (const { stage, delayMs } of delays) {
    await reminderQueue.add(
      reminderJobName,
      { bookingId: booking.id, tenantId, stage },
      {
        delay: delayMs,
        jobId: `${booking.id}__${stage}`,
        // Retries for a reconnecting WhatsApp, an anti-ban pause or a Sheets blip: 30 s, 1, 2, 4, 8 min.
        attempts: 6,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 100,
        removeOnFail: 50,
      },
    );
  }
}
