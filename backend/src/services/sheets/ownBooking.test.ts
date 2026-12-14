import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), readSlotPeople: vi.fn() }));

vi.mock('../../logger.js', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('../../prisma.js', () => ({ prisma: { booking: { findMany: mocks.findMany } } }));
vi.mock('./read.js', () => ({ readSlotPeople: mocks.readSlotPeople }));

import { findOwnBooking } from './ownBooking.js';

const row = (date: string, time: string) => ({ date, time, name: 'Асель', phone: '87028291238' });
const find = () => findOwnBooking('t1', 'c1', 'Asia/Almaty');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-26T03:00:00Z')); // 08:00 in Almaty
  mocks.readSlotPeople.mockResolvedValue({ name: 'Асель', phone: '87028291238' });
});
afterEach(() => vi.useRealTimers());

describe('findOwnBooking', () => {
  it('returns the newest upcoming booking of this chat that the sheet still holds', async () => {
    mocks.findMany.mockResolvedValue([row('2026-11-27', '15:00'), row('2026-11-27', '14:00')]);
    expect(await find()).toEqual({ date: '2026-11-27', time: '15:00' });
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', conversationId: 'c1' },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('ignores an appointment that has already started', async () => {
    mocks.findMany.mockResolvedValue([row('2026-11-26', '07:00')]);
    expect(await find()).toBeNull();
    expect(mocks.readSlotPeople).not.toHaveBeenCalled();
  });

  it('ignores a booking whose sheet row was cleared or given to someone else', async () => {
    mocks.findMany.mockResolvedValue([row('2026-11-27', '15:00')]);
    mocks.readSlotPeople.mockResolvedValue({ name: '', phone: '' });
    expect(await find()).toBeNull();
  });

  it('returns null instead of failing the reply when the sheet cannot be read', async () => {
    mocks.findMany.mockResolvedValue([row('2026-11-27', '15:00')]);
    mocks.readSlotPeople.mockRejectedValue(new Error('403'));
    expect(await find()).toBeNull();
  });
});
