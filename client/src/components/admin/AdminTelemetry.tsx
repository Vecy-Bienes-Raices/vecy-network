import React from 'react';
import { trpc } from '@/lib/trpc';
import {
  Activity,
  Cpu,
  Volume2,
  Users,
  Bell,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';

const ROLE_LABELS: Record<string, string> = {
  agente_inmobiliario: 'Agentes / Inmobiliarias',
  propietario_directo: 'Propietarios Directos',
  comprador_inversionista: 'Compradores / Inversionistas',
  arrendatario: 'Arrendatarios Directos',
};

export default function AdminTelemetry() {
  const { data, isLoading, isError, error, refetch, isFetching } =
    trpc.janIA.getOperationalTelemetry.useQuery(undefined, {
      refetchInterval: 60000,
      refetchOnWindowFocus: false,
      retry: 1,
    });

  const evaluateAlertsMutation = trpc.janIA.evaluateCostAlerts.useMutation({
    onSuccess: (res) => {
      if (res.triggered.length > 0) {
        toast.success(`Evaluación ejecutada: ${res.triggered.length} alerta(s) generada(s).`);
      } else {
        toast.info('Consumo dentro de parámetros normales (0 alertas nuevas).');
      }
      refetch();
    },
    onError: (err) => {
      toast.error(`Error evaluando alertas: ${err.message}`);
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        <p className="text-xs text-muted-foreground uppercase tracking-widest">
          Cargando telemetría en vivo...
        </p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="mt-6 panel-card p-6 border border-amber-500/30 bg-amber-500/5 rounded-2xl">
        <div className="flex items-center gap-3 text-amber-400 mb-2">
          <AlertTriangle className="w-5 h-5" />
          <h3 className="font-bold text-sm uppercase tracking-wider">
            Acceso Restringido / Telemetría No Disponible
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {error?.message || 'Esta vista es exclusiva para administradores autenticados de VECY.'}
        </p>
      </div>
    );
  }

  const { llm, tts, roles, alerts } = data;
  const adres = (data as any).adres;
  const waDiag = (data as any).whatsappDiagnostics;

  return (
    <div className="space-y-6 pt-6">
      {/* Header actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card/60 border border-white/10 rounded-2xl p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-primary" />
            <h2 className="text-base sm:text-lg font-bold text-foreground">
              Observabilidad API &amp; Perfilamiento de Roles
            </h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30">
              {data.version}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Ventana Bogotá: <span className="font-mono text-zinc-300">{data.dateKey}</span> · Entorno:{' '}
            <span className="font-mono text-zinc-300">{data.environment}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => evaluateAlertsMutation.mutate({ dryRun: true })}
            disabled={evaluateAlertsMutation.isPending}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition-all cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Simular Alertas</span>
          </button>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Gemini LLM */}
        <div className="bg-card/80 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400">
                <Cpu className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Google Gemini</h3>
                <p className="text-[11px] text-muted-foreground">
                  100% Gratis Primero · Tope ≤ ${(llm.paidMonthlyCapCop ?? 8000).toLocaleString('es-CO')} COP/mes
                </p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                llm.capExhausted
                  ? 'bg-red-500/15 text-red-300 border-red-500/30'
                  : llm.alertThresholdReached
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              }`}
            >
              {llm.utilizationPct}% tope pago
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Nivel 1 ($0 COP)</p>
              <p className="text-lg font-black text-emerald-400 mt-0.5">{llm.tier1FreeCalls}</p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Nivel 2 Pago</p>
              <p className="text-lg font-black text-amber-300 mt-0.5">
                {llm.tier2PaidCalls} <span className="text-xs font-normal text-zinc-500">/ {llm.paidDailyCap}</span>
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Gasto Est. Hoy (COP)</p>
              <p className="text-sm font-bold text-amber-300 mt-0.5">
                ${Math.round(llm.dailyCostCop ?? 0).toLocaleString('es-CO')}{' '}
                <span className="text-xs font-normal text-zinc-500">
                  / ${(llm.paidDailyCapCop ?? 260).toLocaleString('es-CO')} COP
                </span>
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Gasto Est. Mes ({llm.monthKey || 'Actual'})</p>
              <p className="text-sm font-bold text-emerald-300 mt-0.5">
                ${Math.round(llm.monthlyCostCop ?? 0).toLocaleString('es-CO')}{' '}
                <span className="text-xs font-normal text-zinc-500">
                  / ${(llm.paidMonthlyCapCop ?? 8000).toLocaleString('es-CO')} COP
                </span>
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Umbral Alerta</p>
              <p className="text-sm font-bold text-zinc-200 mt-0.5">{llm.paidAlertThreshold} llamadas</p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Bloqueos Gobernanza</p>
              <p className="text-sm font-bold text-zinc-200 mt-0.5">{llm.paidBudgetBlockedCount}</p>
            </div>
          </div>
        </div>

        {/* TTS Laomedeia */}
        <div className="bg-card/80 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-500/15 text-sky-400">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Voz Laomedeia TTS</h3>
                <p className="text-[11px] text-muted-foreground">Laomedeia Pago vs Salomé Gratis</p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                tts.capExhausted
                  ? 'bg-red-500/15 text-red-300 border-red-500/30'
                  : tts.alertThresholdReached
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
              }`}
            >
              {tts.utilizationPct}% tope global
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Audios Laomedeia</p>
              <p className="text-lg font-black text-sky-400 mt-0.5">
                {tts.paidTtsCalls} <span className="text-xs font-normal text-zinc-500">/ {tts.globalDailyCap}</span>
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Salomé Gratis ($0)</p>
              <p className="text-lg font-black text-emerald-400 mt-0.5">{tts.freeFallbackCalls}</p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Caracteres / Tope</p>
              <p className="text-sm font-bold text-zinc-200 mt-0.5">
                {tts.paidTtsChars} ({tts.maxCharsPerAudio}/audio)
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Degradados por Cuota</p>
              <p className="text-sm font-bold text-zinc-200 mt-0.5">
                {tts.blockedByQuotaCount} ({tts.userDailyCap}/usuario)
              </p>
            </div>
          </div>
        </div>

        {/* Role Distribution */}
        <div className="bg-card/80 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-primary/15 text-primary">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Roles Detectados</h3>
                <p className="text-[11px] text-muted-foreground">
                  {roles.confirmedRolesTotal} confirmados · {roles.unassignedCount} sin rol
                </p>
              </div>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-zinc-300 border border-white/10">
              {roles.totalSessions} sesiones
            </span>
          </div>

          <div className="space-y-2.5">
            {Object.entries(roles.counts).map(([roleKey, count]) => {
              const pct = (roles.percentages as Record<string, number>)[roleKey] || 0;
              return (
                <div key={roleKey} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">{ROLE_LABELS[roleKey] || roleKey}</span>
                    <span className="font-mono text-zinc-400">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#bf953f] to-[#fcf6ba] rounded-full transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ADRES / EPS (BDUA) Provider & Cache Status */}
      {adres && (
        <div className="bg-card/80 border border-amber-500/25 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500/15 text-amber-300">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">Estado ADRES / EPS (BDUA)</h3>
                <p className="text-[11px] text-muted-foreground">
                  Capa 0 API autorizada + Caché persistente 7 días en PostgreSQL
                </p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${
                adres.configured
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              {adres.configured ? 'API AUTORIZADA ACTIVA' : 'MODO RESPALDO $0 COP'}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Proveedor Activo</p>
              <p className="text-sm font-bold text-zinc-100 mt-0.5 truncate" title={adres.endpointLabel}>
                {adres.endpointLabel}
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Consultas API Hoy</p>
              <p className="text-lg font-black text-amber-300 mt-0.5">
                {adres.apiCallsToday} <span className="text-xs font-normal text-zinc-500">/ {adres.dailyCap}</span>
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Aciertos Caché (RAM + 7d PG)</p>
              <p className="text-lg font-black text-emerald-400 mt-0.5">
                {(adres.cacheHitsToday || 0) + (adres.persistentCacheHitsToday || 0)}
              </p>
            </div>
            <div className="bg-black/30 rounded-xl p-3 border border-white/5">
              <p className="text-muted-foreground text-[11px]">Enlaces Directos Entregados</p>
              <p className="text-lg font-black text-sky-400 mt-0.5">{adres.fallbackLinkDeliveriesToday}</p>
            </div>
          </div>

          {!adres.configured && (
            <p className="text-[11px] text-amber-200/80 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
              Para activar consulta EPS 100% sin fricción ni CAPTCHA, configura <code className="font-mono text-amber-200">VERIFIK_API_TOKEN</code> (o <code className="font-mono text-amber-200">ADRES_EXTERNAL_API_URL</code> + <code className="font-mono text-amber-200">ADRES_EXTERNAL_API_KEY</code>) en el <code className="font-mono text-amber-200">.env</code> del VPS.
            </p>
          )}
        </div>
      )}

      {/* Diagnóstico WhatsApp / Signal E2EE & Ingesta de Hoy */}
      {waDiag && (
        <div className="bg-card/80 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-xl ${
                  waDiag.socket?.isReady
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-red-500/15 text-red-400'
                }`}
              >
                <Activity className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  Diagnóstico WhatsApp / Signal E2EE &amp; Ingesta Hoy
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Socket Baileys, escudo móvil Infinix (`e2ee_stanza_queue`), reacciones e ingresos en PostgreSQL ({waDiag.todayIngestion?.dateKey || data.dateKey})
                </p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${
                waDiag.socket?.isReady
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-red-500/15 text-red-300 border-red-500/30'
              }`}
            >
              {waDiag.socket?.isReady ? 'BAILEYS CONECTADO' : 'DESCONECTADO'} · WS: {waDiag.socket?.wsMessagesReceivedCount ?? 0}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-black/30 rounded-xl p-3 border border-white/5 space-y-1">
              <p className="text-muted-foreground text-[11px]">Escudo Infinix E2EE</p>
              <p className="text-lg font-black text-emerald-400">
                {waDiag.e2eeShield?.emptyEncParticipantsFilteredCount ?? 0} filtrados
              </p>
              <p className="text-[11px] text-zinc-400">
                Retry: {waDiag.e2eeShield?.retryRequestDelayMs ?? 900} ms · Máx: {waDiag.e2eeShield?.maxMsgRetryCount ?? 2} · Timeout react: {Math.round((waDiag.e2eeShield?.safeReactTimeoutMs ?? 25000) / 1000)} s
              </p>
              <p className="text-[11px] text-zinc-500 font-mono">
                Receipt failsafe: {waDiag.socket?.receiptFailsafeAckCount ?? 0} · Notif: {waDiag.socket?.notificationFailsafeAckCount ?? 0}
              </p>
            </div>

            <div className="bg-black/30 rounded-xl p-3 border border-white/5 space-y-1">
              <p className="text-muted-foreground text-[11px]">Signal / Descifrado</p>
              <p className="text-lg font-black text-amber-300">
                {waDiag.pipeline?.ciphertextStubCount ?? 0} CIPHERTEXT
              </p>
              <p className="text-[11px] text-zinc-400">
                Bad MAC: {waDiag.signalErrors?.badMacCount ?? 0} · No matching: {waDiag.signalErrors?.noMatchingSessionsCount ?? 0}
              </p>
              <p className="text-[11px] text-zinc-500">
                Key used: {waDiag.signalErrors?.keyUsedAlreadyCount ?? 0} · Purgas: {waDiag.signalErrors?.purgedSessionsCount ?? 0} · Cooldown: {waDiag.signalErrors?.cooldownSuppressedCount ?? 0}
              </p>
            </div>

            <div className="bg-black/30 rounded-xl p-3 border border-white/5 space-y-1">
              <p className="text-muted-foreground text-[11px]">Reacciones WhatsApp</p>
              <p className="text-lg font-black text-sky-400">
                {waDiag.pipeline?.reactionsDeliveredCount ?? 0} entregadas
              </p>
              <p className="text-[11px] text-zinc-400">
                Timeouts: {waDiag.pipeline?.reactionsTimeoutCount ?? 0} · Fallos: {waDiag.pipeline?.reactionsFailedCount ?? 0}
              </p>
              {waDiag.pipeline?.lastReactionError && (
                <p className="text-[10px] text-red-300/90 font-mono truncate" title={waDiag.pipeline.lastReactionError}>
                  Últ. error: {waDiag.pipeline.lastReactionError}
                </p>
              )}
            </div>

            <div className="bg-black/30 rounded-xl p-3 border border-white/5 space-y-1">
              <p className="text-muted-foreground text-[11px]">Ingesta Hoy (PostgreSQL)</p>
              <p className="text-lg font-black text-primary">
                {waDiag.todayIngestion?.propertiesToday ?? 0} ofertas · {waDiag.todayIngestion?.requirementsToday ?? 0} demandas
              </p>
              <p className="text-[11px] text-zinc-400">
                Grupo 1: {(waDiag.todayIngestion?.propertiesGrupo1Today ?? 0) + (waDiag.todayIngestion?.requirementsGrupo1Today ?? 0)} · Externos: {(waDiag.todayIngestion?.propertiesExternalGroupsToday ?? 0) + (waDiag.todayIngestion?.requirementsExternalGroupsToday ?? 0)}
              </p>
              <p className="text-[11px] text-zinc-500">
                DM/Web: {(waDiag.todayIngestion?.propertiesDirectOrWebToday ?? 0) + (waDiag.todayIngestion?.requirementsDirectOrWebToday ?? 0)} · Matches hoy: {waDiag.todayIngestion?.matchesToday ?? 0}
              </p>
            </div>
          </div>

          <div className="bg-black/30 rounded-xl p-3 border border-white/5 space-y-2 text-[11px]">
            <p className="text-muted-foreground">
              Embudo <code className="font-mono">messages.upsert</code>:{' '}
              <span className="font-mono text-zinc-300">
                Upserts: {waDiag.pipeline?.upsertTotalCount ?? 0} · CIPHERTEXT: {waDiag.pipeline?.ciphertextStubCount ?? 0} · Sin msg: {waDiag.pipeline?.skippedNoMessageOtherCount ?? 0} · Protocolo/React: {waDiag.pipeline?.skippedProtocolOrReactionCount ?? 0} · Vacíos: {waDiag.pipeline?.skippedEmptyBodyCount ?? 0} · Antiguos: {waDiag.pipeline?.skippedAgeCount ?? 0} · A listado grupo: {waDiag.pipeline?.enteredGroupListingCount ?? 0} · A DM: {waDiag.pipeline?.enteredDmCount ?? 0} · AssertSessions: {waDiag.pipeline?.ciphertextAssertSessionsCount ?? 0}
              </span>
            </p>
            {Array.isArray(waDiag.pipeline?.recentUpsertTraces) && waDiag.pipeline.recentUpsertTraces.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-white/5 font-mono text-[10px] text-zinc-400">
                {waDiag.pipeline.recentUpsertTraces.slice(-8).reverse().map((ev: any, idx: number) => (
                  <div key={`${ev.at}-${idx}`} className="truncate">
                    <span className="text-zinc-500">{String(ev.at || '').slice(11, 19)}</span> ·{' '}
                    <span className="text-amber-300">{ev.stage}</span> ·{' '}
                    <span className="text-zinc-300">{ev.chatId}</span> · {ev.detail}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Early Alerts Status */}
      <div className="bg-card/70 border border-white/10 rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-foreground">
              Alertas Tempranas Anti-Spam a Eduardo (+{alerts.recipientPhone})
            </h3>
          </div>
          <span
            className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${
              alerts.enabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
            }`}
          >
            {alerts.enabled ? 'ACTIVAS (máx 1/canal/nivel/día)' : 'DESACTIVADAS'}
          </span>
        </div>
        {alerts.dispatchedToday.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No se han disparado alertas hoy ({data.dateKey}). El sistema monitorea automáticamente los umbrales de Gemini Nivel 2 y Voz Laomedeia.
          </p>
        ) : (
          <div className="space-y-2">
            {alerts.dispatchedToday.map((item) => (
              <div
                key={item.key}
                className="text-xs bg-black/30 border border-white/10 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono text-amber-300 font-bold">{item.key}</span>{' '}
                  <span className="text-zinc-300">
                    ({item.currentCount}/{item.cap} · {item.utilizationPct}%)
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground font-mono">
                  {item.sentViaWhatsApp ? 'Enviada WhatsApp' : item.simulatedInTest ? 'Simulada Test' : 'Registrada'} ·{' '}
                  {item.dispatchedAt}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

