export function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit) {
  let token = localStorage.getItem("jania-session-token");
  if (!token) {
    try {
      const key = Object.keys(localStorage).find(key => key.startsWith("sb-") && key.endsWith("-auth-token"));
      if (key) token = JSON.parse(localStorage.getItem(key) || "{}").access_token || null;
    } catch {}
  }
  const headers = new Headers(init?.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return globalThis.fetch(input, { ...init, headers, credentials: "include" });
}

export async function downloadJaniaPdf(rawUrl: string, fileName = "Documento_VECY.pdf") {
  const url = new URL(rawUrl, window.location.origin);
  if (url.origin !== window.location.origin || !/^\/api\/janIA\/(?:attachments\/[^/]+\.pdf|tramites\/[^/]+\/pdf)$/.test(url.pathname)) {
    throw new Error("Este enlace venció. Vuelve a solicitar el documento a JanIA.");
  }
  const response = await authenticatedFetch(url);
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/pdf")) {
    throw new Error("No pude descargar el documento. Revisa tu sesión o vuelve a solicitarlo a JanIA.");
  }
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
}
