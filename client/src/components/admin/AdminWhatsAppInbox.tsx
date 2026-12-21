import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { formatColombiaDate } from "@/lib/dateUtils";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Building2,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  Hand,
  Info,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  QrCode,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

const publicationFormatLabels = {
  text: "Texto", link: "Enlace", image: "Imagen", pdf: "PDF",
  document: "Documento", audio: "Audio", video: "Video",
};

const publicationProcessingLabels = {
  processing: "En revisión",
  reviewed: "Revisión terminada",
  ignored: "Omitido",
  unavailable: "Adjunto sin lectura disponible",
  error: "Error de procesamiento",
};

const publicationItemLabels = {
  saved: "Guardada",
  incomplete: "Datos incompletos",
  not_saved: "Sin guardado confirmado",
  ignored: "Omitida",
  error: "Error de procesamiento",
};

const publicationMatchLabels = {
  pending: "Cruce pendiente",
  completed: "Cruce sin coincidencias",
  deferred: "Cruce aplazado o ya en curso",
  not_evaluated: "Cruce sin evaluación registrada",
  error: "Falló el cruce",
};

const publicationAlertLabels = {
  registered: "Despacho al Grupo 1 registrado",
  not_sent: "Aviso al Grupo 1 sin despacho confirmado",
  error: "Falló el aviso al Grupo 1",
};

type FilterKey = "all" | "official" | "external" | "dm" | "unread";
type DetailTabKey = "chat" | "captures" | "info";

function formatCopQuick(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return "A consultar";
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(num);
}

function getOfficialBadgeLabel(key?: string | null): string | null {
  if (key === "grupo1") return "G1 · Ofertas/Demandas";
  if (key === "grupo2") return "G2 · Tips/Consultas";
  if (key === "grupo3") return "G3 · Comunidad VECY";
  return null;
}

export default function AdminWhatsAppInbox() {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedChatJid, setSelectedChatJid] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "thread">("list");
  const [detailTab, setDetailTab] = useState<DetailTabKey>("chat");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [composerText, setComposerText] = useState("");
  const [activateTakeover, setActivateTakeover] = useState(true);
  const [confirmExternalSend, setConfirmExternalSend] = useState(false);

  const [confirmReconnectSession, setConfirmReconnectSession] = useState(false);
  const [pairingPhoneInput, setPairingPhoneInput] = useState("573192919978");
  const [generatedPairingCode, setGeneratedPairingCode] = useState<string | null>(null);
  const [baileysDialogOpen, setBaileysDialogOpen] = useState(false);

  const baileysDialogRef = useRef<HTMLDialogElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const baileysDialogTitleId = useId();
  const filterTabListId = useId();
  const detailTabListId = useId();

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setConfirmExternalSend(false);
  }, [selectedChatJid]);

  const statusQuery = trpc.whatsappInbox.getStatus.useQuery(undefined, {
    refetchInterval: autoRefresh ? 8000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const chatsQuery = trpc.whatsappInbox.listChats.useQuery(
    {
      filter,
      search: debouncedSearch || undefined,
      limit: 150,
    },
    {
      refetchInterval: autoRefresh ? 8000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  );

  const threadQuery = trpc.whatsappInbox.getThread.useQuery(
    {
      chatJid: selectedChatJid || "placeholder@s.whatsapp.net",
      limit: 80,
    },
    {
      enabled: Boolean(selectedChatJid),
      refetchInterval: autoRefresh && Boolean(selectedChatJid) ? 8000 : false,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  );

  const pairingQuery = trpc.whatsappInbox.getPairingInfo.useQuery(undefined, {
    enabled: baileysDialogOpen,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const syncGroupsMutation = trpc.whatsappInbox.syncGroups.useMutation({
    onSuccess: (res) => {
      toast.success(
        `Sincronizados ${res.synced} grupos (${res.officialCount} oficiales · ${res.externalCount} externos)${res.fromCache ? " [caché]" : ""}.`,
      );
      statusQuery.refetch();
      chatsQuery.refetch();
    },
    onError: (err) => {
      toast.error(`Error sincronizando grupos: ${err.message}`);
    },
  });

  const sendMessageMutation = trpc.whatsappInbox.sendMessage.useMutation({
    onSuccess: () => {
      setComposerText("");
      setConfirmExternalSend(false);
      toast.success("Mensaje enviado por WhatsApp.");
      threadQuery.refetch();
      chatsQuery.refetch();
      statusQuery.refetch();
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const toggleTakeoverMutation = trpc.whatsappInbox.toggleTakeover.useMutation({
    onSuccess: (res) => {
      toast.success(
        res.inHumanTakeover
          ? "Control Humano activado: JanIA guardará silencio en este grupo por 30 min."
          : "JanIA reactivada en este grupo.",
      );
      threadQuery.refetch();
      chatsQuery.refetch();
      statusQuery.refetch();
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const refreshQrMutation = trpc.whatsappInbox.refreshQr.useMutation({
    onSuccess: () => {
      toast.success("Sesión Baileys reinicializada. Revisa el estado o escanea el QR.");
      pairingQuery.refetch();
      statusQuery.refetch();
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const requestPairingCodeMutation = trpc.whatsappInbox.requestPairingCode.useMutation({
    onSuccess: (res) => {
      setGeneratedPairingCode(res.code);
      toast.success(`Código generado para +${res.phone}: ${res.code}`);
      pairingQuery.refetch();
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const chatList = chatsQuery.data || [];

  useEffect(() => {
    if (!selectedChatJid && chatList.length > 0) {
      setSelectedChatJid(chatList[0].jid);
    }
  }, [selectedChatJid, chatList]);

  useEffect(() => {
    if (detailTab === "chat" && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [threadQuery.data?.messages?.length, detailTab, selectedChatJid]);

  // Light-dismiss fallback para navegadores sin HTMLDialogElement.prototype.closedBy (Safari)
  useEffect(() => {
    const dialog = baileysDialogRef.current;
    if (!dialog) return;
    const onClose = () => setBaileysDialogOpen(false);
    dialog.addEventListener("close", onClose);

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isDialogContent =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isDialogContent) {
          dialog.close();
        }
      };
      dialog.addEventListener("click", handleBackdropClick);
      return () => {
        dialog.removeEventListener("close", onClose);
        dialog.removeEventListener("click", handleBackdropClick);
      };
    }

    return () => {
      dialog.removeEventListener("close", onClose);
    };
  }, []);

  const openBaileysDialog = () => {
    setBaileysDialogOpen(true);
    setConfirmReconnectSession(false);
    setGeneratedPairingCode(null);
    baileysDialogRef.current?.showModal();
  };

  const closeBaileysDialog = () => {
    baileysDialogRef.current?.close();
    setBaileysDialogOpen(false);
  };

  const activeThread = threadQuery.data;
  const activeChat = activeThread?.chat || chatList.find((c) => c.jid === selectedChatJid) || null;

  const isExternalGroup = activeChat?.chatType === "external_group";
  const isOfficialGroup = activeChat?.chatType === "official_group";
  const isGroupChat = Boolean(activeChat?.jid?.endsWith("@g.us"));

  const filterTabs: Array<{ id: FilterKey; label: string }> = useMemo(
    () => [
      { id: "all", label: "Todos" },
      { id: "official", label: "Oficiales" },
      { id: "external", label: "Externos" },
      { id: "dm", label: "DMs" },
      { id: "unread", label: "Sin leer" },
    ],
    [],
  );

  const detailTabs: Array<{ id: DetailTabKey; label: string }> = useMemo(() => {
    const propsLen = activeThread?.capturedProperties?.length || 0;
    const reqsLen = activeThread?.capturedRequirements?.length || 0;
    return [
      { id: "chat", label: "Chat en Vivo" },
      { id: "captures", label: `Capturas JanIA (${propsLen + reqsLen})` },
      { id: "info", label: "Info del Grupo" },
    ];
  }, [activeThread?.capturedProperties?.length, activeThread?.capturedRequirements?.length]);

  if (statusQuery.isError) {
    return (
      <div className="mt-6 panel-card p-6 border border-amber-500/30 bg-amber-500/5 rounded-2xl">
        <div className="flex items-center gap-3 text-amber-400 mb-2">
          <AlertTriangle className="w-5 h-5" />
          <h3 className="font-bold text-sm uppercase tracking-wider">
            Acceso Restringido — Bandeja JanIA (WhatsApp Live)
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {statusQuery.error?.message ||
            "Esta bandeja en vivo es exclusiva para superadministradores autenticados de VECY BIENES RAÍCES."}
        </p>
      </div>
    );
  }

  const overview = statusQuery.data;
  const live = overview?.live;
  const stats = overview?.stats;
  const isBotConnected = Boolean(live?.isReady);
  const isBotLoggedOut = Boolean(live?.isLoggedOut);

  const handleSelectChat = (jid: string) => {
    setSelectedChatJid(jid);
    setMobileView("thread");
  };

  const handleSendMessage = () => {
    if (!activeChat) return;
    const trimmed = composerText.trim();
    if (!trimmed) return;
    if (isExternalGroup && !confirmExternalSend) {
      toast.warning(
        "Marca primero la confirmación explícita para escribir en un grupo externo.",
      );
      return;
    }
    sendMessageMutation.mutate({
      chatJid: activeChat.jid,
      text: trimmed,
      activateTakeover: isGroupChat ? activateTakeover : false,
      confirmExternalGroup: isExternalGroup ? confirmExternalSend : false,
    });
  };

  return (
    <div className="space-y-4 pt-5 pb-4">
      {/* ─── TOP BAR: SALUD BAILEYS EN VIVO + CONTADORES ─── */}
      <section className="bg-card/80 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="p-2 rounded-xl bg-[#00ff66]/10 border border-[#00ff66]/30 text-[#00ff66]">
                <MessageSquare className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-black text-foreground tracking-tight">
                Bandeja JanIA · WhatsApp Live (Baileys)
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  isBotConnected
                    ? "bg-[#00ff66]/10 text-[#00ff66] border-[#00ff66]/30"
                    : isBotLoggedOut
                      ? "bg-red-500/15 text-red-300 border-red-500/40"
                      : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                }`}
              >
                {isBotConnected ? (
                  <>
                    <Wifi className="w-3 h-3" /> Conectada (+{live?.phone || "573192919978"})
                  </>
                ) : isBotLoggedOut ? (
                  <>
                    <WifiOff className="w-3 h-3" /> Sesión Cerrada — Requiere QR
                  </>
                ) : (
                  <>
                    <Radio className="w-3 h-3 animate-pulse" /> Reconectando / Local
                  </>
                )}
              </span>
              {live?.waVersion && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-zinc-300 border border-white/10">
                  WA {live.waVersion}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Último mensaje entrante:{" "}
              <span className="text-zinc-200 font-medium">
                {live?.lastIncomingMessageAt
                  ? formatColombiaDate(live.lastIncomingMessageAt)
                  : "En espera de tráfico en vivo (puedes revisar grupos y capturas ya guardadas)"}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => syncGroupsMutation.mutate({ forceRefresh: true })}
              disabled={syncGroupsMutation.isPending}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#bf953f]/15 hover:bg-[#bf953f]/25 text-[#fcf6ba] border border-[#bf953f]/40 transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncGroupsMutation.isPending ? "animate-spin" : ""}`}
              />
              <span>Sincronizar Grupos</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              aria-pressed={autoRefresh}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                autoRefresh
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                  : "bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10"
              }`}
              title="Activar o pausar sondeo automático cada 8 segundos"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoRefresh ? "bg-[#00ff66] animate-pulse" : "bg-zinc-500"
                }`}
              />
              <span>Live 8s</span>
            </button>

            <button
              type="button"
              onClick={openBaileysDialog}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/15 transition-all cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-[#bf953f]" />
              <span>Sesión Baileys &amp; QR</span>
            </button>
          </div>
        </div>

        {/* Mini KPI strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="bg-black/35 border border-white/5 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Grupos Totales</p>
            <p className="text-base font-black text-foreground mt-0.5">{stats?.totalGroups ?? 0}</p>
          </div>
          <div className="bg-black/35 border border-[#bf953f]/25 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-[#bf953f]">Oficiales VECY</p>
            <p className="text-base font-black text-[#fcf6ba] mt-0.5">{stats?.officialGroups ?? 0}</p>
          </div>
          <div className="bg-black/35 border border-white/5 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Grupos Externos</p>
            <p className="text-base font-black text-zinc-200 mt-0.5">{stats?.externalGroups ?? 0}</p>
          </div>
          <div className="bg-black/35 border border-white/5 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Chats Privados DM</p>
            <p className="text-base font-black text-sky-300 mt-0.5">{stats?.totalDms ?? 0}</p>
          </div>
          <div className="bg-black/35 border border-white/5 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Mensajes Hoy (COL)</p>
            <p className="text-base font-black text-emerald-400 mt-0.5">{stats?.messagesTodayBogota ?? 0}</p>
          </div>
          <div className="bg-black/35 border border-white/5 rounded-xl px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Sin Leer / Manual</p>
            <p className="text-base font-black text-amber-300 mt-0.5">
              {stats?.totalUnread ?? 0}{" "}
              <span className="text-xs font-normal text-zinc-400">
                / {stats?.activeTakeoversCount ?? 0} manual
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* ─── WORKSPACE MAESTRO-DETALLE ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 min-h-[580px] lg:h-[calc(100dvh-310px)]">
        {/* LEFT PANE: LISTA DE GRUPOS Y CHATS */}
        <section
          className={`bg-card/80 border border-white/10 rounded-2xl flex flex-col overflow-hidden ${
            mobileView === "thread" ? "hidden lg:flex" : "flex"
          }`}
          aria-label="Lista de grupos y conversaciones de WhatsApp"
        >
          <div className="p-3 border-b border-white/10 space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar grupo, teléfono o texto..."
                aria-label="Buscar grupo, teléfono o mensaje"
                className="w-full bg-black/40 border border-white/10 focus:border-[#bf953f]/60 rounded-xl pl-9 pr-3 py-2 text-xs text-foreground placeholder:text-zinc-500 outline-none transition-colors"
              />
            </div>

            <div
              id={filterTabListId}
              className="vecy-inbox-tabs pb-0.5"
              aria-label="Filtrar conversaciones de WhatsApp"
              {...({ focusgroup: "tablist nomemory" } as any)}
            >
              {filterTabs.map((t) => {
                const isSelected = filter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    {...(isSelected ? ({ focusgroupstart: "" } as any) : {})}
                    onClick={() => setFilter(t.id)}
                    className={`vecy-inbox-tab px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? "text-[#fcf6ba] bg-[#bf953f]/15"
                        : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto vecy-inbox-scroller p-2 space-y-1.5">
            {chatsQuery.isLoading ? (
              <div className="flex flex-col items-center justify-center py-14 gap-2 text-xs text-muted-foreground">
                <div className="w-6 h-6 rounded-full border-2 border-[#bf953f]/30 border-t-[#bf953f] animate-spin" />
                <span>Cargando chats y grupos...</span>
              </div>
            ) : chatList.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-2">
                <Users className="w-8 h-8 text-zinc-500 mx-auto opacity-60" />
                <p className="text-xs font-semibold text-zinc-300">
                  No hay chats que coincidan con este filtro
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Pulsa &ldquo;Sincronizar Grupos&rdquo; cuando Baileys esté conectado para listar todos tus grupos activos.
                </p>
              </div>
            ) : (
              chatList.map((chat) => {
                const isSelected = selectedChatJid === chat.jid;
                const officialLabel = getOfficialBadgeLabel(chat.officialGroupKey);
                const hasTime =
                  chat.lastMessageAt && new Date(chat.lastMessageAt).getTime() > 1_000_000_000_000;
                return (
                  <button
                    key={chat.jid}
                    type="button"
                    onClick={() => handleSelectChat(chat.jid)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      isSelected
                        ? "bg-gradient-to-r from-[#bf953f]/20 via-[#bf953f]/10 to-transparent border-[#bf953f]/50 shadow-[0_0_15px_rgba(191,149,63,0.12)]"
                        : "bg-black/25 border-white/5 hover:bg-white/5 hover:border-white/10"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-foreground truncate">{chat.title}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {officialLabel ? (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[#bf953f]/20 text-[#fcf6ba] border border-[#bf953f]/40">
                              {officialLabel}
                            </span>
                          ) : chat.chatType === "external_group" ? (
                            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-white/10">
                              Grupo Externo
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              DM Privado
                            </span>
                          )}

                          {chat.inHumanTakeover && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                              Manual
                            </span>
                          )}

                          {chat.isBlacklisted && (
                            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
                              Omitido
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {hasTime && (
                          <span className="text-[10px] text-zinc-400 font-mono">
                            {formatColombiaDate(chat.lastMessageAt).split(",")[1]?.trim() ||
                              formatColombiaDate(chat.lastMessageAt)}
                          </span>
                        )}
                        {chat.unreadCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00ff66] text-black text-[10px] font-black flex items-center justify-center">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>

                    {chat.lastMessagePreview && (
                      <p className="text-[11px] text-zinc-400 line-clamp-1">
                        {chat.lastMessageSender ? `${chat.lastMessageSender}: ` : ""}
                        {chat.lastMessagePreview}
                      </p>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-zinc-500 pt-0.5">
                      <span className="font-mono">
                        🏠 {chat.propertiesCount ?? 0} · 📝 {chat.requirementsCount ?? 0}
                      </span>
                      {chat.participantsCount > 0 && (
                        <span>👥 {chat.participantsCount}</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT PANE: HILO EN VIVO + CAPTURAS JANIA + COMPOSER */}
        <section
          className={`bg-card/80 border border-white/10 rounded-2xl flex flex-col overflow-hidden ${
            mobileView === "list" ? "hidden lg:flex" : "flex"
          }`}
          aria-label="Detalle del chat seleccionado"
        >
          {!activeChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#bf953f]/15 border border-[#bf953f]/30 flex items-center justify-center text-[#bf953f]">
                <MessageSquare className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-foreground">
                Selecciona un grupo o conversación DM
              </h3>
              <p className="text-xs text-muted-foreground max-w-md">
                Aquí podrás inspeccionar en vivo los mensajes de tus grupos oficiales y externos, revisar las ofertas y demandas capturadas por JanIA y responder manualmente si lo deseas.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="p-3.5 sm:p-4 border-b border-white/10 space-y-3 shrink-0 bg-black/25">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileView("list")}
                      className="lg:hidden p-1.5 rounded-lg bg-white/5 border border-white/10 text-zinc-300 hover:text-white"
                      aria-label="Volver a lista de chats"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black text-foreground truncate">
                        {activeChat.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400 mt-0.5">
                        <span className="font-mono truncate max-w-[230px]">{activeChat.jid}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(activeChat.jid);
                            toast.info("JID copiado al portapapeles.");
                          }}
                          className="text-zinc-400 hover:text-[#bf953f] cursor-pointer"
                          title="Copiar JID"
                          aria-label="Copiar JID"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {activeChat.participantsCount > 0 && (
                          <span>· {activeChat.participantsCount} miembros</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isGroupChat && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleTakeoverMutation.mutate({
                          chatJid: activeChat.jid,
                          paused: !activeChat.inHumanTakeover,
                        })
                      }
                      disabled={toggleTakeoverMutation.isPending}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shrink-0 ${
                        activeChat.inHumanTakeover
                          ? "bg-amber-500/20 text-amber-200 border-amber-500/50 hover:bg-amber-500/30"
                          : "bg-white/5 text-zinc-200 border-white/15 hover:bg-white/10"
                      }`}
                    >
                      {activeChat.inHumanTakeover ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Reactivar JanIA</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                          <span>Pausar JanIA (30m)</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Inner Tabs (Chat / Capturas / Info) */}
                <div
                  id={detailTabListId}
                  className="vecy-inbox-tabs"
                  aria-label="Vistas del chat seleccionado"
                  {...({ focusgroup: "tablist nomemory" } as any)}
                >
                  {detailTabs.map((dt) => {
                    const isSelected = detailTab === dt.id;
                    return (
                      <button
                        key={dt.id}
                        type="button"
                        id={`detail-tab-${dt.id}`}
                        role="tab"
                        aria-selected={isSelected}
                        {...(isSelected ? ({ focusgroupstart: "" } as any) : {})}
                        onClick={() => setDetailTab(dt.id)}
                        className={`vecy-inbox-tab px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? "text-[#fcf6ba] bg-[#bf953f]/15"
                            : "text-zinc-400 hover:text-zinc-200 hover:bg-white/5"
                        }`}
                      >
                        {dt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB PANEL: CHAT EN VIVO */}
              <div
                role="tabpanel"
                aria-labelledby="detail-tab-chat"
                hidden={detailTab !== "chat"}
                className={detailTab === "chat" ? "flex-1 flex flex-col min-h-0" : undefined}
              >
                <div className="flex-1 overflow-y-auto vecy-inbox-scroller p-4 space-y-3">
                  {activeThread?.passiveContext && activeThread.passiveContext.length > 0 && (
                    <div className="bg-[#bf953f]/10 border border-[#bf953f]/30 rounded-xl p-3 text-xs space-y-1">
                      <p className="font-bold text-[#fcf6ba] flex items-center gap-1.5">
                        <Bot className="w-3.5 h-3.5" /> Contexto pasivo reciente observado por JanIA (30m)
                      </p>
                      <div className="space-y-0.5 text-[11px] text-zinc-300">
                        {activeThread.passiveContext.slice(-4).map((ctx, idx) => (
                          <p key={idx} className="truncate">
                            <span className="font-semibold text-[#bf953f]">{ctx.senderName}:</span>{" "}
                            {ctx.text}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}

                  {threadQuery.isLoading ? (
                    <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
                      <div className="w-5 h-5 rounded-full border-2 border-[#bf953f]/30 border-t-[#bf953f] animate-spin" />
                      <span>Cargando mensajes...</span>
                    </div>
                  ) : !activeThread || activeThread.messages.length === 0 ? (
                    <div className="text-center py-12 px-4 space-y-2">
                      <MessageSquare className="w-8 h-8 text-zinc-500 mx-auto opacity-50" />
                      <p className="text-xs font-semibold text-zinc-300">
                        Aún no hay mensajes capturados en tiempo real para este chat
                      </p>
                      <p className="text-[11px] text-muted-foreground max-w-md mx-auto">
                        Baileys no descarga el historial antiguo para proteger tu cuenta; a partir de ahora cada mensaje entrante o saliente aparecerá aquí al instante. Revisa la pestaña{" "}
                        <span className="text-[#bf953f] font-semibold">Capturas JanIA</span>{" "}
                        para ver las ofertas y demandas ya indexadas de este grupo.
                      </p>
                    </div>
                  ) : (
                    activeThread.messages.map((m) => {
                      const isInbound = m.direction === "inbound";
                      const isAdminOut = m.direction === "outbound_admin";
                      return (
                        <div
                          key={`${m.id}-${m.waMessageId || m.createdAt}`}
                          className={`flex ${isInbound ? "justify-start" : "justify-end"}`}
                        >
                          <div
                            className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs border space-y-1 ${
                              isInbound
                                ? "bg-black/45 border-white/10 text-zinc-100 rounded-tl-sm"
                                : isAdminOut
                                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-50 rounded-tr-sm"
                                  : "bg-[#bf953f]/15 border-[#bf953f]/35 text-[#fcf6ba] rounded-tr-sm"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3 text-[10px]">
                              <span
                                className={`font-bold ${
                                  isInbound
                                    ? "text-[#bf953f]"
                                    : isAdminOut
                                      ? "text-emerald-300"
                                      : "text-[#fcf6ba]"
                                }`}
                              >
                                {isInbound
                                  ? m.senderName || (m.senderPhone ? `+${m.senderPhone}` : "Participante")
                                  : isAdminOut
                                    ? `Admin (${(m.metadata as any)?.sentByAdminEmail || "VECY"})`
                                    : "JanIA Bot"}
                              </span>
                              <span className="text-zinc-400 font-mono">
                                {formatColombiaDate(m.createdAt)}
                              </span>
                            </div>

                            {m.quotedText && (
                              <div className="text-[10px] text-zinc-300 bg-black/30 border-l-2 border-[#bf953f] pl-2 py-1 rounded-r">
                                {m.quotedText}
                              </div>
                            )}

                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {m.body}
                            </p>

                            {isInbound && m.publicationFormat ? (
                              <details className="border-t border-white/10 pt-1.5 text-[11px] text-zinc-300">
                                <summary className="cursor-pointer break-words">
                                  {publicationFormatLabels[m.publicationFormat]} · {m.publicationProcessing
                                    ? publicationProcessingLabels[m.publicationProcessing.status]
                                    : "Recibido"}
                                </summary>
                                {m.publicationProcessing?.combined && (
                                  <p className="mt-1">Revisión conjunta con otros mensajes de este envío.</p>
                                )}
                                {!!m.publicationProcessing?.missingAttachments && (
                                  <p className="mt-1">
                                    {m.publicationProcessing.missingAttachments === 1
                                      ? "Un adjunto sin descargar"
                                      : `${m.publicationProcessing.missingAttachments} adjuntos sin descargar`}
                                  </p>
                                )}
                                {m.publicationProcessing?.items?.length ? (
                                  <ul className="mt-1 space-y-1">
                                    {m.publicationProcessing.items.map((item, index) => {
                                      const match = item.kind && item.listingId
                                        ? m.publicationMatches?.[`${item.kind}:${item.listingId}`]
                                        : undefined;
                                      return (
                                        <li key={index}>
                                          <span className="font-semibold">
                                            {item.kind === "property" ? "Oferta" : item.kind === "requirement" ? "Demanda" : "Publicación"}
                                            {item.listingId ? ` #${item.listingId}` : ""} · {publicationItemLabels[item.status]}
                                          </span>
                                          {!!item.missingCount && (
                                            <p>{item.missingCount} {item.missingCount === 1 ? "dato pendiente" : "datos pendientes"}</p>
                                          )}
                                          {match && (
                                            <p>
                                              {match.status === "completed" && match.matchIds?.length
                                                ? match.matchIds.map(id => `#M${id}`).join(", ")
                                                : publicationMatchLabels[match.status]}
                                              {match.group1Alert ? ` · ${publicationAlertLabels[match.group1Alert]}` : ""}
                                            </p>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : null}
                              </details>
                            ) : m.hasMedia && (
                              <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-300">
                                Adjunto: {m.messageType}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* COMPOSER */}
                <div className="p-3 sm:p-4 border-t border-white/10 bg-black/35 space-y-2.5 shrink-0">
                  {isExternalGroup && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/35 rounded-xl px-3 py-2 text-[11px] text-amber-200">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>
                          <strong>Grupo Externo (Ingesta Fantasma):</strong> JanIA nunca escribe automáticamente aquí.
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={confirmExternalSend}
                          onChange={(e) => setConfirmExternalSend(e.target.checked)}
                          className="accent-amber-400"
                        />
                        <span>Confirmar envío manual</span>
                      </label>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder={
                        isOfficialGroup
                          ? "Escribir en grupo oficial VECY desde la cuenta de JanIA..."
                          : isExternalGroup
                            ? "Escribir manualmente en grupo externo (requiere confirmación)..."
                            : "Responder mensaje privado (DM) por WhatsApp..."
                      }
                      className="flex-1 bg-black/50 border border-white/15 focus:border-[#bf953f]/60 rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-zinc-500 outline-none resize-none"
                    />
                    <button
                      type="button"
                      onClick={handleSendMessage}
                      disabled={
                        sendMessageMutation.isPending ||
                        !composerText.trim() ||
                        (isExternalGroup && !confirmExternalSend)
                      }
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-[#bf953f] via-[#fcf6ba] to-[#bf953f] text-black hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{sendMessageMutation.isPending ? "Enviando..." : "Enviar"}</span>
                    </button>
                  </div>

                  {isGroupChat && (
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activateTakeover}
                          onChange={(e) => setActivateTakeover(e.target.checked)}
                          className="accent-[#bf953f]"
                        />
                        <Hand className="w-3 h-3 text-amber-400" />
                        <span>Activar Control Humano 30 min al enviar (silencia respuesta automática de JanIA)</span>
                      </label>
                      <span className="hidden sm:inline font-mono text-[10px]">
                        Enter envía · Shift+Enter nueva línea
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* TAB PANEL: CAPTURAS JANIA (OFERTAS & DEMANDAS DEL GRUPO) */}
              <div
                role="tabpanel"
                aria-labelledby="detail-tab-captures"
                hidden={detailTab !== "captures"}
                className={
                  detailTab === "captures"
                    ? "flex-1 overflow-y-auto vecy-inbox-scroller p-4 space-y-5"
                    : undefined
                }
              >
                <div className="space-y-2.5">
                  <h4 className="text-xs font-black uppercase tracking-wider text-[#bf953f] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" /> Ofertas Inmobiliarias Captadas ({activeThread?.capturedProperties?.length || 0})
                  </h4>
                  {!activeThread?.capturedProperties?.length ? (
                    <p className="text-xs text-muted-foreground bg-black/25 border border-white/5 rounded-xl p-3">
                      Sin inmuebles registrados todavía con origen directo en este chat.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {activeThread.capturedProperties.map((p: any) => (
                        <div
                          key={p.id}
                          className="bg-black/35 border border-white/10 rounded-xl p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-foreground line-clamp-1">{p.name}</p>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#bf953f]/15 text-[#fcf6ba] shrink-0">
                              #{p.id}
                            </span>
                          </div>
                          <p className="text-[11px] text-emerald-400 font-bold">
                            {formatCopQuick(p.price)} · {p.transactionType} · {p.propertyType}
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            {p.city || "Colombia"} · {p.zone}
                            {p.areaTotal ? ` · ${p.areaTotal} m²` : ""}
                          </p>
                          <div className="flex items-center justify-between text-[10px] text-zinc-500 pt-1">
                            <span className="truncate">
                              {p.nombreUsuarioWhatsapp || p.idUsuarioWhatsapp || "Broker"}
                            </span>
                            <a
                              href={`/property/${p.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#bf953f] hover:underline shrink-0"
                            >
                              <span>Ver ficha</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-black uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5" /> Demandas / Requerimientos Captados ({activeThread?.capturedRequirements?.length || 0})
                  </h4>
                  {!activeThread?.capturedRequirements?.length ? (
                    <p className="text-xs text-muted-foreground bg-black/25 border border-white/5 rounded-xl p-3">
                      Sin requerimientos registrados todavía con origen directo en este chat.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {activeThread.capturedRequirements.map((r: any) => (
                        <div
                          key={r.id}
                          className="bg-black/35 border border-white/10 rounded-xl p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-bold text-foreground line-clamp-1">
                              {r.name || `${r.tipoInmuebleDeseado} en ${r.zonaDeseada || r.ciudadDeseada}`}
                            </p>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 shrink-0">
                              REQ #{r.id}
                            </span>
                          </div>
                          <p className="text-[11px] text-sky-300 font-bold">
                            Presupuesto: {formatCopQuick(r.presupuestoMax)} · {r.tipoNegocioDeseado}
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            {r.ciudadDeseada} · {r.zonaDeseada || "Sector abierto"}
                          </p>
                          <p className="text-[10px] text-zinc-500 truncate">
                            {r.nombreUsuarioWhatsapp || r.idUsuarioWhatsapp || "Solicitante"} ·{" "}
                            {formatColombiaDate(r.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* TAB PANEL: INFO DEL GRUPO */}
              <div
                role="tabpanel"
                aria-labelledby="detail-tab-info"
                hidden={detailTab !== "info"}
                className={
                  detailTab === "info"
                    ? "flex-1 overflow-y-auto vecy-inbox-scroller p-4 space-y-4 text-xs"
                    : undefined
                }
              >
                <div className="bg-black/35 border border-white/10 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-[#bf953f] font-bold">
                    <Info className="w-4 h-4" />
                    <span>Ficha Técnica de la Conversación</span>
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <dt className="text-[10px] uppercase text-zinc-500">JID WhatsApp</dt>
                      <dd className="font-mono text-zinc-200 break-all">{activeChat.jid}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase text-zinc-500">Clasificación</dt>
                      <dd className="text-zinc-200 font-semibold">
                        {isOfficialGroup
                          ? "Grupo Oficial VECY"
                          : isExternalGroup
                            ? "Grupo Externo (Ingesta Silenciosa)"
                            : "Chat Directo (DM)"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase text-zinc-500">Participantes</dt>
                      <dd className="text-zinc-200">{activeChat.participantsCount || "N/A"}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] uppercase text-zinc-500">Control Humano</dt>
                      <dd className={activeChat.inHumanTakeover ? "text-amber-300 font-bold" : "text-emerald-400"}>
                        {activeChat.inHumanTakeover ? "Activo (JanIA pausada 30 min)" : "Inactivo (JanIA atenta)"}
                      </dd>
                    </div>
                  </dl>

                  {(activeChat.metadata as any)?.inviteLink && (
                    <div className="pt-2 border-t border-white/5">
                      <p className="text-[10px] uppercase text-zinc-500 mb-1">Enlace Oficial</p>
                      <a
                        href={(activeChat.metadata as any).inviteLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[#bf953f] hover:underline break-all"
                      >
                        <span>{(activeChat.metadata as any).inviteLink}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* ─── NATIVE DIALOG: SESIÓN BAILEYS, TELEMETRÍA Y VINCULACIÓN QR / CÓDIGO ─── */}
      <dialog
        ref={baileysDialogRef}
        closedby="any"
        aria-labelledby={baileysDialogTitleId}
        className="m-auto w-[95vw] max-w-2xl rounded-2xl bg-[#0e0e0f] border border-[#bf953f]/40 text-foreground p-0 shadow-2xl overflow-hidden"
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-3 bg-black/40">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-[#bf953f]" />
            <h3 id={baileysDialogTitleId} className="text-sm sm:text-base font-black text-foreground">
              Sesión Baileys, Diagnóstico y Vinculación QR
            </h3>
          </div>
          <button
            type="button"
            onClick={closeBaileysDialog}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer"
            aria-label="Cerrar diálogo de sesión Baileys"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto vecy-inbox-scroller text-xs">
          <div className="bg-[#bf953f]/10 border border-[#bf953f]/30 rounded-xl p-3 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#bf953f] shrink-0 mt-0.5" />
            <p className="text-zinc-200 leading-relaxed">
              {overview?.baileysSessionReminder ||
                "WhatsApp Multi-Device exige que el teléfono principal no permanezca desconectado más de 14 días. Aquí puedes verificar la estabilidad en tiempo real."}
            </p>
          </div>

          {/* Telemetría Baileys */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-black/40 border border-white/10 rounded-xl p-2.5">
              <p className="text-[10px] text-zinc-500 uppercase">Estado Socket</p>
              <p className={`font-bold mt-0.5 ${isBotConnected ? "text-[#00ff66]" : "text-amber-300"}`}>
                {isBotConnected ? "Conectado" : isBotLoggedOut ? "Desvinculado" : "Desconectado"}
              </p>
            </div>
            <div className="bg-black/40 border border-white/10 rounded-xl p-2.5">
              <p className="text-[10px] text-zinc-500 uppercase">Reconexiones / Cortes</p>
              <p className="font-mono font-bold text-zinc-200 mt-0.5">
                {live?.reconnectAttempts ?? 0} / {live?.totalDisconnects ?? 0}
              </p>
            </div>
            <div className="bg-black/40 border border-white/10 rounded-xl p-2.5">
              <p className="text-[10px] text-zinc-500 uppercase">Status / Failsafe ACK</p>
              <p className="font-mono font-bold text-zinc-200 mt-0.5">
                {live?.statusAckCount ?? 0} / {live?.failsafeAckCount ?? 0}
              </p>
            </div>
            <div className="bg-black/40 border border-white/10 rounded-xl p-2.5">
              <p className="text-[10px] text-zinc-500 uppercase">Cola Offline</p>
              <p className="font-mono font-bold text-zinc-200 mt-0.5">
                {live?.offlineDrainActive ? "Drenando..." : "Limpia"}
              </p>
            </div>
          </div>

          {live?.lastDisconnectReason && (
            <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 font-mono">
              Último corte ({String(live.lastDisconnectCode)}): {live.lastDisconnectReason}
            </p>
          )}

          {/* QR Preview if available */}
          {pairingQuery.data?.qrDataUrl && (
            <div className="flex flex-col items-center gap-2 bg-white rounded-xl p-4 w-fit mx-auto">
              <img
                src={pairingQuery.data.qrDataUrl}
                alt="Código QR Baileys JanIA"
                className="w-52 h-52 object-contain"
              />
              <span className="text-[11px] text-black font-bold">
                Escanea desde WhatsApp → Dispositivos Vinculados
              </span>
            </div>
          )}

          {/* Guarded Actions */}
          <div className="border-t border-white/10 pt-4 space-y-3">
            {isBotConnected && (
              <label className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-[11px] text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmReconnectSession}
                  onChange={(e) => setConfirmReconnectSession(e.target.checked)}
                  className="accent-amber-400 mt-0.5"
                />
                <span>
                  La sesión actual ya está <strong>conectada</strong>. Marca esta casilla solo si necesitas forzar una reinicialización de QR o código de vinculación.
                </span>
              </label>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
              <button
                type="button"
                onClick={() =>
                  refreshQrMutation.mutate({ confirmReconnect: confirmReconnectSession })
                }
                disabled={refreshQrMutation.isPending || (isBotConnected && !confirmReconnectSession)}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[#bf953f]/20 hover:bg-[#bf953f]/30 text-[#fcf6ba] border border-[#bf953f]/40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshQrMutation.isPending ? "animate-spin" : ""}`} />
                <span>Generar / Refrescar QR</span>
              </button>

              <div className="flex flex-1 gap-2">
                <input
                  type="tel"
                  value={pairingPhoneInput}
                  onChange={(e) => setPairingPhoneInput(e.target.value)}
                  placeholder="573192919978"
                  aria-label="Número de WhatsApp para código de vinculación"
                  className="flex-1 bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-foreground outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    requestPairingCodeMutation.mutate({
                      phone: pairingPhoneInput,
                      confirmReconnect: confirmReconnectSession,
                    })
                  }
                  disabled={
                    requestPairingCodeMutation.isPending ||
                    (isBotConnected && !confirmReconnectSession)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-zinc-100 border border-white/15 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                >
                  <Smartphone className="w-3.5 h-3.5 text-[#bf953f]" />
                  <span>Código 8 dígitos</span>
                </button>
              </div>
            </div>

            {generatedPairingCode && (
              <div className="bg-emerald-500/15 border border-emerald-500/40 rounded-xl p-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="text-emerald-200 font-semibold">Código de vinculación:</span>
                </div>
                <span className="font-mono text-base font-black tracking-widest text-[#00ff66]">
                  {generatedPairingCode}
                </span>
              </div>
            )}
          </div>
        </div>
      </dialog>
    </div>
  );
}
