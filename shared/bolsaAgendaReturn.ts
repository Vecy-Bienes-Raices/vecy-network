export const BOLSA_AGENDA_PENDING_KEY = "vecy_bolsa_agenda_pending_v1";
export const BOLSA_AGENDA_TTL_MS = 2 * 60 * 60 * 1000;

export interface PendingBolsaAgendaContext {
  propertyId: number;
  enrollmentId?: string;
  returnPath: string;
  savedAt: number;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildBolsaAgendaPath(params: {
  propertyId: number;
  enrollmentId?: string | null;
}): string {
  const pid = Number(params.propertyId);
  if (!Number.isFinite(pid) || pid <= 0) {
    return "/bolsa";
  }
  const cleanEnr = String(params.enrollmentId || "").trim();
  if (cleanEnr) {
    return `/agenda/${pid}?from=bolsa&enrollmentId=${encodeURIComponent(cleanEnr)}`;
  }
  return `/agenda/${pid}?from=bolsa`;
}

export function savePendingBolsaAgendaContext(
  params: { propertyId: number; enrollmentId?: string | null },
  storage?: StorageLike | null,
): PendingBolsaAgendaContext {
  const pid = Number(params.propertyId);
  const cleanEnr = String(params.enrollmentId || "").trim() || undefined;
  const returnPath = buildBolsaAgendaPath({ propertyId: pid, enrollmentId: cleanEnr });
  const ctx: PendingBolsaAgendaContext = {
    propertyId: pid,
    enrollmentId: cleanEnr,
    returnPath,
    savedAt: Date.now(),
  };

  const target = storage ?? getDefaultStorage();
  if (target) {
    try {
      target.setItem(BOLSA_AGENDA_PENDING_KEY, JSON.stringify(ctx));
      target.setItem("vecy_login_return_url", returnPath);
      target.setItem("vecy_agenda_return_url", returnPath);
    } catch {
      // ignore storage quota errors
    }
  }

  return ctx;
}

export function readPendingBolsaAgendaContext(
  storage?: StorageLike | null,
): PendingBolsaAgendaContext | null {
  const target = storage ?? getDefaultStorage();
  if (!target) return null;

  try {
    const raw = target.getItem(BOLSA_AGENDA_PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingBolsaAgendaContext> | null;
    if (
      !parsed ||
      typeof parsed.propertyId !== "number" ||
      !Number.isFinite(parsed.propertyId) ||
      parsed.propertyId <= 0 ||
      typeof parsed.returnPath !== "string" ||
      !parsed.returnPath.startsWith("/agenda/") ||
      typeof parsed.savedAt !== "number"
    ) {
      target.removeItem(BOLSA_AGENDA_PENDING_KEY);
      return null;
    }

    if (Date.now() - parsed.savedAt > BOLSA_AGENDA_TTL_MS) {
      target.removeItem(BOLSA_AGENDA_PENDING_KEY);
      return null;
    }

    return {
      propertyId: parsed.propertyId,
      enrollmentId: typeof parsed.enrollmentId === "string" && parsed.enrollmentId.trim()
        ? parsed.enrollmentId.trim()
        : undefined,
      returnPath: parsed.returnPath,
      savedAt: parsed.savedAt,
    };
  } catch {
    try {
      target.removeItem(BOLSA_AGENDA_PENDING_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearPendingBolsaAgendaContext(storage?: StorageLike | null): void {
  const target = storage ?? getDefaultStorage();
  if (!target) return;

  try {
    target.removeItem(BOLSA_AGENDA_PENDING_KEY);
    target.removeItem("vecy_login_return_url");
    target.removeItem("vecy_agenda_return_url");
  } catch {
    // ignore
  }
}
