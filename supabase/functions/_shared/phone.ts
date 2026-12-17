// Normalize a phone number to E.164. Bare 10-digit numbers are treated as US.
export function normalizePhone(raw: string): string | null {
  const s = (raw ?? '').trim().replace(/^whatsapp:/i, '').replace(/^telegram:/i, '')
  const digits = s.replace(/[^\d]/g, '')
  if (s.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
  if (s.startsWith('00') && digits.length >= 10) return `+${digits.slice(2)}`
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

export const prettyPhone = (e164: string) => {
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/)
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : e164
}
