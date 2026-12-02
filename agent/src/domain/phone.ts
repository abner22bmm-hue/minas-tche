/**
 * Normaliza números de telefone para formato canônico de dígitos (ex.: 5534999990001)
 * para garantir isolamento estrito de sessão entre clientes no WhatsApp Cloud API.
 */
export function normalizePhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) {
    throw new Error(`Número de telefone inválido: "${rawPhone}"`);
  }
  return digits;
}

export function normalizeTextForMatching(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
