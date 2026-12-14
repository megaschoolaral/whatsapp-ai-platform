export const lastDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);

/** True when the sheet row still holds the client who booked: same phone (last 10 digits) or same name. */
export function sameClient(booking: { name: string; phone: string }, cell: { name: string; phone: string }): boolean {
  const samePhone = lastDigits(booking.phone).length > 0 && lastDigits(booking.phone) === lastDigits(cell.phone);
  const sameName = booking.name.trim() !== '' && booking.name.trim().toLowerCase() === cell.name.trim().toLowerCase();
  return samePhone || sameName;
}
