export const REQ_DRAFT_STORAGE_KEY = "vecy_pending_requirement_draft_v1";
export const REQ_DRAFT_OPEN_FLAG = "vecy_reopen_req_modal_after_login";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function savePendingRequirementDraft(
  storage: StorageLike,
  draft: Record<string, unknown>,
): void {
  storage.setItem(REQ_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  storage.setItem(REQ_DRAFT_OPEN_FLAG, "1");
  storage.setItem("vecy_login_return_url", "/demandas");
}

export function consumeReopenRequirementModalFlag(storage: StorageLike): boolean {
  const flag = storage.getItem(REQ_DRAFT_OPEN_FLAG);
  if (flag === "1") {
    storage.removeItem(REQ_DRAFT_OPEN_FLAG);
    return true;
  }
  return false;
}

export function readPendingRequirementDraft(
  storage: StorageLike,
): Record<string, any> | null {
  const raw = storage.getItem(REQ_DRAFT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPendingRequirementDraft(storage: StorageLike): void {
  storage.removeItem(REQ_DRAFT_STORAGE_KEY);
  storage.removeItem(REQ_DRAFT_OPEN_FLAG);
}
