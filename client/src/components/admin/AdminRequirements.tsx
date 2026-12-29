import React, { useState } from 'react';
import { trpc } from '@/lib/trpc';
import { 
  Search, ClipboardList, Filter, Calendar, MapPin, 
  DollarSign, Building2, SlidersHorizontal, ArrowUpDown, ExternalLink
} from 'lucide-react';

export default function AdminRequirements() {
  const { data: requirements = [], isLoading, refetch } = trpc.janIA.getAllRequirements.useQuery(undefined, {
    refetchInterval: false, // Evita descargar todos los requerimientos cada 60s
    staleTime: 300000,      // 5 minutos de frescura
    refetchOnWindowFocus: false,
  });

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterNeg, setFilterNeg] = useState('all');
  const [filterVigencia, setFilterVigencia] = useState<'active_10' | 'expired' | 'all'>('active_10');
  const [currentPage, setCurrentPage] = useState(1);

  // Estadísticas de Vigencia
  const totalCount = requirements.length;
  const activeCount = requirements.filter((r: any) => {
    const daysAgo = Math.max(0, Math.floor((Date.now() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60 * 24)));
    return daysAgo <= 10 && r.status !== 'expired';
  }).length;
  const expiredCount = totalCount - activeCount;

  // Filtrado de requerimientos
  const filteredReqs = requirements.filter((r: any) => {
    const raw = (r.rawText || r.name || '').toLowerCase();
    const searchMatch = 
      raw.includes(search.toLowerCase()) || 
      (r.idUsuarioWhatsapp || '').includes(search);
      
    const typeMatch = filterType === 'all' || r.tipoInmuebleDeseado === filterType;
    const negMatch = filterNeg === 'all' || r.tipoNegocioDeseado === filterNeg;

    const daysAgo = Math.max(0, Math.floor((Date.now() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60 * 24)));
    const isOut = daysAgo > 10 || r.status === 'expired';

    let vigenciaMatch = true;
    if (filterVigencia === 'active_10') {
      vigenciaMatch = !isOut;
    } else if (filterVigencia === 'expired') {
      vigenciaMatch = isOut;
    }

    return searchMatch && typeMatch && negMatch && vigenciaMatch;
  });

  const ITEMS_PER_PAGE = 20;
  const totalPages = Math.ceil(filteredReqs.length / ITEMS_PER_PAGE) || 1;
  const paginatedReqs = filteredReqs.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const formatPhoneDisplay = (phone: string | null) => {
    if (!phone) return 'Sin teléfono';
    const clean = phone.split('@')[0];
    return `+${clean.substring(0, 2)} ${clean.substring(2, 5)} ${clean.substring(5, 8)} ${clean.substring(8)}`;
  };

  const formatCOP = (val: string | number | null) => {
    if (!val) return "N/E";
    const num = parseFloat(String(val));
    if (isNaN(num) || num === 0) return "N/E";
    return num.toLocaleString('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
  };

  const translateType = (type: string | null) => {
    if (!type) return 'N/E';
    const dict: Record<string, string> = {
      apartment: 'Apartamento',
      house: 'Casa',
      building: 'Edificio',
      warehouse: 'Bodega',
      farm: 'Finca',
      hotel: 'Hotel',
      office: 'Oficina',
      land: 'Lote/Terreno',
      commercial: 'Local Comercial',
      loft: 'Loft',
      consultorio: 'Consultorio'
    };
    return dict[type] || type;
  };

  const translateNeg = (neg: string | null) => {
    if (!neg) return 'N/E';
    const dict: Record<string, string> = {
      venta: 'Venta',
      arriendo: 'Arriendo',
      arriendo_temporal: 'Renta Temporal'
    };
    return dict[neg] || neg;
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* ENCABEZADO */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-widest text-[#bf953f] flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-[#bf953f]" />
            Buscador de Requerimientos (Demanda)
          </h2>
          <p className="text-zinc-400 text-xs mt-1">
            Historial de búsquedas y necesidades de clientes captadas en tiempo real desde los grupos y DMs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="bg-emerald-950/40 border border-emerald-500/20 px-3 py-2 rounded-xl text-center">
            <p className="text-[10px] text-emerald-400 uppercase tracking-widest font-semibold">⚡ Vigentes (≤10d)</p>
            <p className="text-xl font-black text-emerald-300">{isLoading ? '...' : activeCount}</p>
          </div>
          <div className="bg-rose-950/30 border border-rose-500/20 px-3 py-2 rounded-xl text-center">
            <p className="text-[10px] text-rose-400 uppercase tracking-widest font-semibold">🔴 OUT / Vencidos</p>
            <p className="text-xl font-black text-rose-400">{isLoading ? '...' : expiredCount}</p>
          </div>
          <div className="bg-[#0a0a0f]/74 backdrop-blur-md border border-[#d4af37]/25 px-3 py-2 rounded-xl text-center">
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">Total Histórico</p>
            <p className="text-xl font-black text-white">{isLoading ? '...' : totalCount}</p>
          </div>
        </div>
      </div>

      {/* FILTROS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        {/* BUSCADOR */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="text"
            placeholder="Buscar por teléfono o palabras clave..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/50 border border-white/5 rounded-xl py-2.5 pl-10 pr-4 text-xs text-white focus:outline-none focus:border-[#bf953f]/50 transition-colors"
          />
        </div>

        {/* FILTRAR VIGENCIA (REGLA DOCTRINAL 10 DÍAS) */}
        <div className="relative">
          <Filter className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <select
            value={filterVigencia}
            onChange={(e) => { setFilterVigencia(e.target.value as any); setCurrentPage(1); }}
            className="w-full bg-zinc-900/50 border border-emerald-500/30 rounded-xl py-2.5 pl-10 pr-4 text-xs text-emerald-400 font-bold appearance-none focus:outline-none focus:border-emerald-400 transition-colors"
          >
            <option className="bg-[#0c0c0e] text-emerald-400" value="active_10">⚡ Vigentes (≤ 10 días)</option>
            <option className="bg-[#0c0c0e] text-rose-400" value="expired">🔴 OUT / Vencidos (&gt; 10 días)</option>
            <option className="bg-[#0c0c0e] text-zinc-300" value="all">📋 Todos (Histórico Completo)</option>
          </select>
        </div>

        {/* FILTRAR TIPO INMUEBLE */}
        <div className="relative">
          <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <select
            value={filterType}
            onChange={(e) => { setFilterType(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/50 border border-white/5 rounded-xl py-2.5 pl-10 pr-4 text-xs text-white appearance-none focus:outline-none focus:border-[#bf953f]/50 transition-colors"
          >
            <option value="all">Todos los Inmuebles</option>
            <option value="apartment">Apartamento</option>
            <option value="loft">Loft</option>
            <option value="house">Casa</option>
            <option value="office">Oficina</option>
            <option value="commercial">Local Comercial</option>
            <option value="warehouse">Bodega</option>
            <option value="land">Lote/Terreno</option>
            <option value="consultorio">Consultorio</option>
          </select>
        </div>

        {/* FILTRAR TIPO NEGOCIO */}
        <div className="relative">
          <SlidersHorizontal className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <select
            value={filterNeg}
            onChange={(e) => { setFilterNeg(e.target.value); setCurrentPage(1); }}
            className="w-full bg-zinc-900/50 border border-white/5 rounded-xl py-2.5 pl-10 pr-4 text-xs text-white appearance-none focus:outline-none focus:border-[#bf953f]/50 transition-colors"
          >
            <option value="all">Todos los Negocios</option>
            <option value="venta">Venta</option>
            <option value="arriendo">Arriendo</option>
            <option value="arriendo_temporal">Renta Temporal</option>
          </select>
        </div>
      </div>

      {/* CONTENIDO PRINCIPAL */}
      {isLoading ? (
        <div className="bg-[#0a0a0f]/74 backdrop-blur-md border border-[#d4af37]/20 rounded-2xl p-12 text-center text-zinc-400 text-xs">
          Cargando requerimientos de la base de datos...
        </div>
      ) : filteredReqs.length === 0 ? (
        <div className="bg-[#0a0a0f]/74 backdrop-blur-md border border-[#d4af37]/20 rounded-2xl p-12 text-center text-zinc-400 text-xs">
          No se encontraron requerimientos registrados con los criterios seleccionados.
        </div>
      ) : (
        <div className="bg-[#0a0a0f]/74 backdrop-blur-md border border-[#d4af37]/22 rounded-2xl overflow-hidden">
          {/* VISTA ESCRITORIO (TABLE) */}
          <div className="hidden md:block overflow-x-auto scrollbar-thin">
            <table className="w-full border-collapse text-left min-w-[650px]">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-[10px] uppercase tracking-widest text-zinc-500 font-bold">
                  <th className="py-3.5 px-4 w-12">ID</th>
                  <th className="py-3.5 px-4 w-44">Buscador (Contacto)</th>
                  <th className="py-3.5 px-4">Descripción del Requerimiento</th>
                  <th className="py-3.5 px-4 w-36">Tipo Inmueble</th>
                  <th className="py-3.5 px-4 w-32">Negocio</th>
                  <th className="py-3.5 px-4 w-40">Presupuesto</th>
                  <th className="py-3.5 px-4 w-32">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {paginatedReqs.map((r: any) => {
                  const rawPhone = r.idUsuarioWhatsapp?.split('@')[0] || '';
                  
                  return (
                    <tr key={r.id} className="hover:bg-white/[0.01] transition-colors cv-auto-card">
                      <td className="py-4 px-4 font-mono text-zinc-500">#{r.id}</td>
                      <td className="py-4 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-zinc-200">{formatPhoneDisplay(r.idUsuarioWhatsapp)}</p>
                            <p className="text-[10px] text-zinc-500 font-mono select-all">+{rawPhone}</p>
                          </div>
                          {rawPhone && (
                            <a 
                              href={`https://wa.me/${rawPhone}`} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="bg-[#25D366] hover:bg-[#20ba5a] text-black text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-0.5 transition-colors"
                            >
                              WA <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="max-w-md">
                          <p className="font-bold text-zinc-300 mb-1">{r.name || 'Búsqueda de Inmueble'}</p>
                          <p className="text-[11px] text-zinc-500 font-mono leading-relaxed bg-black/20 p-2 rounded-lg border border-white/5 line-clamp-2 hover:line-clamp-none transition-all duration-300">
                            {r.rawText || 'Sin descripción detallada.'}
                          </p>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span className="bg-zinc-800 text-zinc-300 border border-zinc-700 px-2 py-1 rounded text-[10px] font-bold">
                          {translateType(r.tipoInmuebleDeseado)}
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <span className={`px-2 py-1 rounded text-[10px] font-bold border ${
                          r.tipoNegocioDeseado === 'venta' 
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' 
                            : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                        }`}>
                          {translateNeg(r.tipoNegocioDeseado)}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-zinc-300 font-mono font-bold">
                        {formatCOP(r.presupuestoMax)}
                      </td>
                      <td className="py-4 px-4 text-zinc-500 text-[11px]">
                        {(() => {
                          const daysAgo = Math.max(0, Math.floor((Date.now() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60 * 24)));
                          const isOut = daysAgo > 10 || r.status === 'expired';
                          return (
                            <div className="flex flex-col gap-1">
                              <span className="flex items-center gap-1 text-zinc-400">
                                <Calendar className="w-3.5 h-3.5" />
                                {new Date(r.createdAt).toLocaleDateString('es-CO', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: '2-digit'
                                })}
                              </span>
                              {isOut ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-rose-500/10 text-rose-400 border border-rose-500/20 w-fit">
                                  🔴 OUT ({daysAgo}d)
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 w-fit">
                                  🟢 Vigente ({daysAgo}d)
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* VISTA MÓVIL (CARDS) */}
          <div className="grid grid-cols-1 gap-3 p-3 md:hidden">
            {paginatedReqs.map((r: any) => {
              const rawPhone = r.idUsuarioWhatsapp?.split('@')[0] || '';
              const daysAgo = Math.max(0, Math.floor((Date.now() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60 * 24)));
              const isOut = daysAgo > 10 || r.status === 'expired';
              return (
                <div key={r.id} className="bg-[#0a0a0f]/76 backdrop-blur-md border border-[#d4af37]/20 p-4 rounded-2xl space-y-3 shadow-md cv-auto-card">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[10px] text-zinc-500 font-mono">#{r.id}</span>
                        {isOut ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            🔴 OUT ({daysAgo}d)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            🟢 Vigente ({daysAgo}d)
                          </span>
                        )}
                      </div>
                      <h4 className="font-bold text-white text-sm break-words">{r.name || 'Búsqueda de Inmueble'}</h4>
                    </div>
                    {rawPhone && (
                      <a 
                        href={`https://wa.me/${rawPhone}`} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="bg-[#25D366] hover:bg-[#20ba5a] text-black text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 shrink-0 shadow-md min-h-[36px]"
                      >
                        WA <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <p className="text-xs text-zinc-400 bg-black/40 p-2.5 rounded-xl border border-white/5 leading-relaxed">
                    {r.rawText || 'Sin descripción detallada.'}
                  </p>

                  <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2.5">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-zinc-500">Presupuesto</p>
                      <p className="font-bold text-[#bf953f] text-sm font-mono">{formatCOP(r.presupuestoMax)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase font-bold text-zinc-500">Contacto</p>
                      <p className="text-xs font-bold text-zinc-300 select-all">{formatPhoneDisplay(r.idUsuarioWhatsapp)}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="bg-zinc-800 text-zinc-300 border border-zinc-700 px-2 py-0.5 rounded text-[10px] font-bold">
                      {translateType(r.tipoInmuebleDeseado)}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      r.tipoNegocioDeseado === 'venta' 
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' 
                        : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                    }`}>
                      {translateNeg(r.tipoNegocioDeseado)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* PAGINACIÓN */}
          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-white/5 bg-black/40 text-xs">
              <span className="text-zinc-500 text-center sm:text-left">
                Mostrando {(currentPage - 1) * ITEMS_PER_PAGE + 1} - {Math.min(currentPage * ITEMS_PER_PAGE, filteredReqs.length)} de {filteredReqs.length} requerimientos
              </span>
              <div className="flex items-center gap-1.5">
                <button 
                  disabled={currentPage === 1} 
                  onClick={() => { setCurrentPage(p => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="px-3 py-1.5 rounded-lg border border-white/10 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none hover:bg-white/5 transition"
                >
                  ‹ Anterior
                </button>
                <span className="px-2 font-bold text-zinc-200">
                  Pág. {currentPage} de {totalPages}
                </span>
                <button 
                  disabled={currentPage === totalPages} 
                  onClick={() => { setCurrentPage(p => Math.min(totalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="px-3 py-1.5 rounded-lg border border-white/10 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none hover:bg-white/5 transition"
                >
                  Siguiente ›
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
