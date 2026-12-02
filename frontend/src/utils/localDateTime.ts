/** datetime-local uses the device timezone, while the API uses Unix seconds. */
export function toLocalDateTime(epoch: number | null | undefined): string {
  if (epoch == null) return '';
  const date = new Date(epoch * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalDateTime(
  value: string,
  originalEpoch: number | null | undefined,
  originalInput: string,
): number | null {
  if (!value) return null;
  // An untouched minute-precision input must retain the original seconds.
  if (originalEpoch != null && value === originalInput) return originalEpoch;
  const epoch = new Date(value).getTime() / 1000;
  if (!Number.isFinite(epoch) || toLocalDateTime(epoch) !== value) {
    throw new Error('Thời gian không hợp lệ trong múi giờ hiện tại.');
  }
  return Math.floor(epoch);
}
