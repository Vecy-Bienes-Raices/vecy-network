export const BOLSA_MAX_PROMOTERS_PER_PROPERTY = 7;
export const BOLSA_REF_PREFIX = "VP-";
export const BOLSA_SCORING_POINTS = {
  valid_click: 1,
  deep_interaction: 3,
  scheduled_visit: 10,
} as const;

export type BolsaScoringEventType = keyof typeof BOLSA_SCORING_POINTS;

export const LEY_527_BOLSA_TERMS_VERSION = "LEY527-BOLSA-40101040-2026-v1";

export const LEY_527_BOLSA_TERMS_SUMMARY =
  "Acepto electrónicamente las reglas de reparto de la Bolsa Colaborativa VECY conforme a la Ley 527 de 1999: sobre la comisión estándar del 3 % (o la pactada), en cruce directo sin bolsa aplica 40 % captador / 20 % VECY / 40 % colocador; en operación con Bolsa Colaborativa aplica 40 % captador / 10 % VECY / 10 % Bolsa (distribuido proporcionalmente por puntos verificados entre hasta 7 promotores) / 40 % colocador. Si como promotor además aporto al comprador final, acumulo el 40 % de colocador más mi cuota proporcional del 10 %. Me comprometo a respetar la protección del captador original y no intentar eludir la trazabilidad de la plataforma.";

export function isBolsaRefCode(code?: string | null): boolean {
  return typeof code === "string" && code.trim().toUpperCase().startsWith(BOLSA_REF_PREFIX);
}

export interface BolsaPromoterPointInput {
  promoterUserId: number;
  promoterName?: string;
  points: number;
}

export interface BolsaLiquidationInput {
  salePriceCop: number;
  commissionPct?: number;
  isBolsaOperation: boolean;
  promoters?: BolsaPromoterPointInput[];
  buyerBroughtByPromoterId?: number | null;
}

export interface BolsaPromoterPayout {
  promoterUserId: number;
  promoterName: string;
  points: number;
  bolsaSharePct: number;
  bolsaShareCop: number;
  broughtBuyer: boolean;
  colocadorCop: number;
  totalPayoutCop: number;
}

export interface BolsaLiquidationResult {
  mode: "direct_40_20_40" | "bolsa_40_10_10_40";
  salePriceCop: number;
  commissionPct: number;
  totalCommissionCop: number;
  captadorCop: number;
  vecyCop: number;
  bolsaCop: number;
  colocadorCop: number;
  totalPoints: number;
  promotersBreakdown: BolsaPromoterPayout[];
}

export function calculateBolsaLiquidation(input: BolsaLiquidationInput): BolsaLiquidationResult {
  const salePriceCop = Math.max(0, Math.round(Number(input.salePriceCop || 0)));
  const rawPct = input.commissionPct === undefined ? 3 : Number(input.commissionPct);
  const commissionPct = Number.isFinite(rawPct) && rawPct > 0 ? rawPct : 3;
  const totalCommissionCop = Math.round((salePriceCop * commissionPct) / 100);

  const rawPromoters = Array.isArray(input.promoters)
    ? input.promoters.slice(0, BOLSA_MAX_PROMOTERS_PER_PROPERTY)
    : [];

  if (!input.isBolsaOperation || rawPromoters.length === 0) {
    const captadorCop = Math.round(totalCommissionCop * 0.4);
    const vecyCop = Math.round(totalCommissionCop * 0.2);
    const colocadorCop = Math.max(0, totalCommissionCop - captadorCop - vecyCop);
    return {
      mode: "direct_40_20_40",
      salePriceCop,
      commissionPct,
      totalCommissionCop,
      captadorCop,
      vecyCop,
      bolsaCop: 0,
      colocadorCop,
      totalPoints: 0,
      promotersBreakdown: [],
    };
  }

  const captadorCop = Math.round(totalCommissionCop * 0.4);
  const vecyCop = Math.round(totalCommissionCop * 0.1);
  const bolsaCop = Math.round(totalCommissionCop * 0.1);
  const colocadorCop = Math.max(0, totalCommissionCop - captadorCop - vecyCop - bolsaCop);

  const normalized = rawPromoters.map((p) => ({
    promoterUserId: Number(p.promoterUserId),
    promoterName: (p.promoterName || `Promotor #${p.promoterUserId}`).trim(),
    points: Math.max(0, Math.round(Number(p.points || 0))),
  }));

  const totalPoints = normalized.reduce((acc, p) => acc + p.points, 0);

  // Orden determinista para asignar residuo de redondeo al promotor líder
  let leaderIdx = 0;
  for (let i = 1; i < normalized.length; i++) {
    if (normalized[i].points > normalized[leaderIdx].points) {
      leaderIdx = i;
    }
  }

  const breakdown: BolsaPromoterPayout[] = normalized.map((p) => {
    const ratio = totalPoints > 0 ? p.points / totalPoints : 1 / normalized.length;
    const bolsaShareCop = Math.round(bolsaCop * ratio);
    const broughtBuyer =
      input.buyerBroughtByPromoterId != null &&
      Number(input.buyerBroughtByPromoterId) === p.promoterUserId;
    const promoterColocadorCop = broughtBuyer ? colocadorCop : 0;
    return {
      promoterUserId: p.promoterUserId,
      promoterName: p.promoterName,
      points: p.points,
      bolsaSharePct: Number((ratio * 100).toFixed(2)),
      bolsaShareCop,
      broughtBuyer,
      colocadorCop: promoterColocadorCop,
      totalPayoutCop: bolsaShareCop + promoterColocadorCop,
    };
  });

  const distributedBolsa = breakdown.reduce((acc, p) => acc + p.bolsaShareCop, 0);
  const roundingDiff = bolsaCop - distributedBolsa;
  if (roundingDiff !== 0 && breakdown[leaderIdx]) {
    breakdown[leaderIdx].bolsaShareCop = Math.max(0, breakdown[leaderIdx].bolsaShareCop + roundingDiff);
    breakdown[leaderIdx].totalPayoutCop =
      breakdown[leaderIdx].bolsaShareCop + breakdown[leaderIdx].colocadorCop;
  }

  return {
    mode: "bolsa_40_10_10_40",
    salePriceCop,
    commissionPct,
    totalCommissionCop,
    captadorCop,
    vecyCop,
    bolsaCop,
    colocadorCop,
    totalPoints,
    promotersBreakdown: breakdown,
  };
}
