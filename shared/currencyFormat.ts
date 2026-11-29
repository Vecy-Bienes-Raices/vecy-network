/**
 * Formatea valores numéricos o cadenas decimales (p. ej. MySQL DECIMAL "1050000000.00")
 * en pesos colombianos sin convertir los centavos ".00" en dos ceros extra.
 */
export function formatCOP(val: string | number): string {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return '';
    return '$ ' + Math.round(val).toLocaleString('es-CO');
  }
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '';

  // Cadena decimal sin formato (4+ dígitos seguidos antes de un único punto y 1-2 decimales)
  // evita confundir "$ 1.050.00" (edición manual con Backspace) con un DECIMAL(15,2) de BD.
  if (/^-?\d{4,}\.\d{1,2}$/.test(trimmed)) {
    const rounded = Math.round(Number(trimmed));
    return rounded > 0 ? '$ ' + rounded.toLocaleString('es-CO') : '';
  }

  const clean = trimmed.replace(/[^\d]/g, '');
  if (!clean) return '';
  return '$ ' + Number(clean).toLocaleString('es-CO');
}

/**
 * Formatea estrictamente valores provenientes de BD / IA (cualquier longitud decimal ".00").
 */
export function formatCOPFromDb(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    const rounded = Math.round(val);
    return Number.isFinite(rounded) && rounded > 0 ? '$ ' + rounded.toLocaleString('es-CO') : '';
  }
  const trimmed = String(val).trim();
  if (!trimmed) return '';
  if (/^-?\d+(?:\.\d{1,2})$/.test(trimmed)) {
    const rounded = Math.round(Number(trimmed));
    return rounded > 0 ? '$ ' + rounded.toLocaleString('es-CO') : '';
  }
  return formatCOP(trimmed);
}

/**
 * Extrae el entero en pesos colombianos eliminando símbolos y centavos de BD sin multiplicarlos x100.
 */
export function cleanCOP(val: string | number): string {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(Math.round(val)) : '';
  }
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '';
  if (/^-?\d{4,}\.\d{1,2}$/.test(trimmed)) {
    return String(Math.round(Number(trimmed)));
  }
  return trimmed.replace(/[^\d]/g, '');
}
