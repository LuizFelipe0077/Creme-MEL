export function formatOrderNumber(value: number | string): string {
  const number = Number(value)
  if (Number.isSafeInteger(number) && number > 0) {
    return String(number).padStart(2, '0')
  }
  return String(value).padStart(2, '0')
}
