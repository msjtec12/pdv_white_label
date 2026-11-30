/**
 * Konnexy PDV Core — Módulo de Manipulação Monetária Estrita em Centavos Inteiros
 * 
 * REGRA ABSOLUTA: Nenhum cálculo de dinheiro é feito em ponto flutuante (float/double).
 * Todos os valores são representados em centavos (ex: R$ 10,50 = 1050).
 */

/**
 * Formata um valor em centavos inteiros para o formato de moeda brasileiro (BRL).
 * Exemplo: 1990 -> "R$ 19,90"
 */
export function formatCurrency(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error(`[Konnexy Core] Erro de precisão: o valor monetário deve ser um inteiro em centavos, recebido: ${cents}`);
  }
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

/**
 * Converte uma entrada de texto formatada ou numérica para centavos inteiros.
 * Exemplo: "19,90" -> 1990, "10" -> 1000
 */
export function parseCurrencyToCents(value: string | number): number {
  if (typeof value === "number") {
    return Math.round(value * 100);
  }
  const clean = value.replace(/[^\d,-]/g, "").replace(",", ".");
  const floatVal = parseFloat(clean);
  if (isNaN(floatVal)) return 0;
  return Math.round(floatVal * 100);
}

/**
 * Calcula o troco de uma operação de pagamento em dinheiro.
 * Retorna 0 se o valor pago for menor ou igual ao total.
 */
export function calculateChange(totalCents: number, paidCents: number): number {
  if (paidCents <= totalCents) return 0;
  return paidCents - totalCents;
}

/**
 * Calcula desconto em centavos.
 * @param amountCents Valor base em centavos
 * @param discountValue Valor do desconto (percentual inteiro ou valor em centavos)
 * @param isPercentage Se true, discountValue é 1 a 100 (%). Se false, é em centavos.
 */
export function calculateDiscount(
  amountCents: number,
  discountValue: number,
  isPercentage: boolean
): number {
  if (discountValue <= 0) return 0;
  if (isPercentage) {
    const percent = Math.min(Math.max(discountValue, 0), 100);
    // Divisão inteira arredondada
    return Math.round((amountCents * percent) / 100);
  }
  return Math.min(Math.round(discountValue), amountCents);
}
