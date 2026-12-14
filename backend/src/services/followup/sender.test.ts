import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findConversation: vi.fn(),
  findTenant: vi.fn(),
  findFollowups: vi.fn(),
  findBookings: vi.fn(),
  send: vi.fn(),
}));

vi.mock('../../logger.js', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('../../prisma.js', () => ({
  prisma: {
    conversation: { findFirst: mocks.findConversation },
    tenant: { findUnique: mocks.findTenant },
    tenantFollowupSettings: { findUnique: mocks.findFollowups },
    booking: { findMany: mocks.findBookings },
  },
}));
vi.mock('../whatsapp/manager.js', () => ({ getSession: () => ({ status: 'connected', sock: {} }) }));
vi.mock('../whatsapp/outbound.js', () => ({ sendHumanLikeText: mocks.send }));
vi.mock('../conversations/store.js', () => ({ appendMessage: vi.fn() }));
vi.mock('../realtime/socketRooms.js', () => ({ emitToTenant: vi.fn() }));

import { sendFollowup } from './sender.js';

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  // 03:00 UTC = 08:00 in Almaty on 2026-11-26
  vi.setSystemTime(new Date('2026-11-26T03:00:00Z'));
  mocks.findConversation.mockResolvedValue({ id: 'c1', status: 'ai_active' });
  mocks.findTenant.mockResolvedValue({ status: 'active', timezone: 'Asia/Almaty' });
  mocks.findFollowups.mockResolvedValue({ enabled: true, message1Text: 'one', message2Text: 'two' });
  mocks.findBookings.mockResolvedValue([]);
  mocks.send.mockResolvedValue({ sent: true });
});
afterEach(() => vi.useRealTimers());

const run = () => sendFollowup('t1', 'c1', '123@lid', '12h');

describe('sendFollowup and bookings', () => {
  it('follows up a client who has not booked', async () => {
    await run();
    expect(mocks.findBookings).toHaveBeenCalledWith({ where: { tenantId: 't1', conversationId: 'c1' } });
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ text: 'two' }));
  });

  it('stays silent when the client has an upcoming appointment', async () => {
    mocks.findBookings.mockResolvedValue([{ date: '2026-11-28', time: '10:00' }]);
    await run();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('stays silent within a day after the appointment', async () => {
    mocks.findBookings.mockResolvedValue([{ date: '2026-11-25', time: '09:00' }]);
    await run();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('follows up again once the appointment is more than a day old', async () => {
    mocks.findBookings.mockResolvedValue([{ date: '2026-11-25', time: '07:00' }]);
    await run();
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
});
