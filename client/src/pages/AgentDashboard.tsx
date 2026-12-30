import React, { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Copy, Check, Shield, ShieldCheck, Plus, Search, BarChart3, Zap, Sparkles,
  Loader2, Globe, FileText, Palette, Bot, CalendarCheck, EyeOff,
  Download, Share2, ExternalLink, TrendingUp, QrCode, Calculator, Wand2, FileSignature,
  Users, Mail, FileCheck2, Upload, Trash2
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";
import UnifiedPublishModal from "@/components/publish/UnifiedPublishModal";
import AgentProptechSuite from "@/components/AgentProptechSuite";
import AgentCtlStudyTool from "@/components/proptech/AgentCtlStudyTool";
import PrivateJaniaChannelPanel from "@/components/proptech/PrivateJaniaChannelPanel";
import CrmKanbanBoard from "@/components/crm/CrmKanbanBoard";
import EmailAutomationPanel from "@/components/crm/EmailAutomationPanel";
import WhatsappAlertsPanel from "@/components/agent/WhatsappAlertsPanel";
import {
  AGENT_AI_PRESETS,
  resolveAgentAiPresetId,
  type AgentAiPresetId,
} from "../../../shared/agentAiPresets";
import { isAdminUser } from "../../../shared/authRouting";
import { VECY_CONTACT_EMAIL } from "../../../shared/const";
import {
  normalizeTemplateStyle,
  VECY_TEMPLATE_OPTIONS,
  type CanonicalVecyTemplateStyle,
} from "../../../shared/propertyFichaTemplates";
import { getDisplayPropertyRefCode, matchesPropertyAdminSearch } from "../../../shared/propertyAdminSearch";
import { computeContrastRatio, evaluateBrandContrast, pickReadableTextColor } from "../../../shared/brandContrast";
import { cropCircularPngAvatar } from "@/lib/imageOptimizer";

type DashboardTab = "properties" | "crm" | "email_automation" | "links" | "branding" | "pro_tools" | "legal_suite" | "alerts" | "billing" | "analytics" | "claim" | "publish";
type DashboardModuleId = "inmuebles" | "crm_suite" | "sitio_ia" | "bolsa_suite" | "legal_alertas";
type PersonalityOption = "normal" | "audaz" | "profesional" | "extrovertida" | "seria" | "cordial";

const PERSONALITY_OPTIONS: Array<{ id: PersonalityOption; label: string; desc: string }> = [
  { id: "normal", label: "Normal", desc: "Equilibrada, clara y servicial" },
  { id: "audaz", label: "Audaz", desc: "Persuasiva, enfocada en cierre rápido" },
  { id: "profesional", label: "Profesional", desc: "Ejecutiva, corporativa y jurídica" },
  { id: "extrovertida", label: "Extrovertida", desc: "Entusiasta, cálida y carismática" },
  { id: "seria", label: "Seria", desc: "Directa al grano, sobria y financiera" },
  { id: "cordial", label: "Cordial", desc: "Empática, paciente y hospitalaria" },
];

export default function AgentDashboard() {
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    if (typeof window === "undefined") return "properties";
    const t = new URLSearchParams(window.location.search).get("tab");
    if (
      t === "emails" ||
      t === "email_automation"
    ) {
      return "email_automation";
    }
    if (
      t === "crm" ||
      t === "branding" ||
      t === "pro_tools" ||
      t === "legal_suite" ||
      t === "alerts" ||
      t === "billing" ||
      t === "links" ||
      t === "analytics" ||
      t === "claim" ||
      t === "publish"
    ) {
      return t;
    }
    return "properties";
  });
  const [isUnifiedModalOpen, setIsUnifiedModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<any>(null);
  const [propertySearch, setPropertySearch] = useState("");

  // Magic Assist inputs
  const [publishText, setPublishText] = useState("");
  const [publishUrl, setPublishUrl] = useState("");

  // Form states (Inline Publisher)
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formPropertyType, setFormPropertyType] = useState<
    "apartment" | "house" | "building" | "warehouse" | "farm" | "hotel" | "office" | "land" | "commercial" | "loft" | "consultorio"
  >("apartment");
  const [formTransactionType, setFormTransactionType] = useState<"venta" | "arriendo" | "arriendo_temporal">("venta");
  const [formPrice, setFormPrice] = useState("");
  const [formCity, setFormCity] = useState("Bogotá");
  const [formZone, setFormZone] = useState("");
  const [formNeighborhood, setFormNeighborhood] = useState("");
  const [formBedrooms, setFormBedrooms] = useState<number>(0);
  const [formBathrooms, setFormBathrooms] = useState<number>(0);
  const [formGarages, setFormGarages] = useState<number>(0);
  const [formStratum, setFormStratum] = useState<number>(3);
  const [formAreaTotal, setFormAreaTotal] = useState("");
  const [formIsAmoblado, setFormIsAmoblado] = useState(false);

  // Estados de Marca & Micro-Sitio (Identidad Propia VECY)
  const [agencyName, setAgencyName] = useState("");
  const [slogan, setSlogan] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [customLogoUrl, setCustomLogoUrl] = useState("");
  const [uploadingBrandLogo, setUploadingBrandLogo] = useState(false);
  const [primaryColor, setPrimaryColor] = useState("#d4af37");
  const [secondaryColor, setSecondaryColor] = useState("#0a0a0a");
  const [templateStyle, setTemplateStyle] = useState<CanonicalVecyTemplateStyle>("vecy-executive");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [nit, setNit] = useState("");
  const [showNetworkCatalog, setShowNetworkCatalog] = useState(true);
  const [biography, setBiography] = useState("");
  const [heroTitle, setHeroTitle] = useState("");
  const [heroBannerUrl, setHeroBannerUrl] = useState("");
  const [uploadingHeroBanner, setUploadingHeroBanner] = useState(false);
  const [trustHighlights, setTrustHighlights] = useState<string[]>([]);
  const [tiktokUrl, setTiktokUrl] = useState("");
  const [aiAvatarUrl, setAiAvatarUrl] = useState("");
  const [aiWhatsappFallback, setAiWhatsappFallback] = useState("");
  const [uploadingAiAvatar, setUploadingAiAvatar] = useState(false);

  // Estados del asistente "Armar mi sitio con JanIA en 15 segundos" ($0 COP)
  const [aiBuilderOpen, setAiBuilderOpen] = useState(false);
  const [aiBuilderCity, setAiBuilderCity] = useState("");
  const [aiBuilderSpecialty, setAiBuilderSpecialty] = useState("residencial");
  const [aiBuilderStyle, setAiBuilderStyle] = useState<"auto" | CanonicalVecyTemplateStyle>("auto");
  const [aiBuilderTone, setAiBuilderTone] = useState<"cercano" | "ejecutivo" | "lujo" | "moderno">("ejecutivo");
  const [aiBuilderStatusMsg, setAiBuilderStatusMsg] = useState("");

  // Estados de Herramientas Pro (Vecy Agenda Pro + Widget Agente IA Personalizable)
  const [agendaProEnabled, setAgendaProEnabled] = useState(true);
  const [agendaNotifyEmail, setAgendaNotifyEmail] = useState("");
  const [agendaNotifyWhatsapp, setAgendaNotifyWhatsapp] = useState("");
  const [agendaCustomHeader, setAgendaCustomHeader] = useState("");

  const [aiWidgetEnabled, setAiWidgetEnabled] = useState(true);
  const [aiAgentName, setAiAgentName] = useState("Sofía");
  const [aiGender, setAiGender] = useState<"female" | "male">("female");
  const [aiPersonality, setAiPersonality] = useState<PersonalityOption>("profesional");
  const [customAiIdentityMode, setCustomAiIdentityMode] = useState(false);
  const [aiCustomPrompt, setAiCustomPrompt] = useState("");
  const [aiWelcomeMessage, setAiWelcomeMessage] = useState("");
  const [roiCalculatorEnabled, setRoiCalculatorEnabled] = useState(true);
  const [janiaSearchEnabled, setJaniaSearchEnabled] = useState(true);
  const [instantValuatorEnabled, setInstantValuatorEnabled] = useState(true);
  const [virtualStagingEnabled, setVirtualStagingEnabled] = useState(true);
  const [contractGeneratorEnabled, setContractGeneratorEnabled] = useState(true);

  const { data: myProperties, refetch: refetchProps, isLoading: loadingProps } = trpc.agent.getMyProperties.useQuery();
  const { data: availableProperties, refetch: refetchAvailable, isLoading: loadingAvailable } = trpc.agent.getAvailablePropertiesToClaim.useQuery();
  const { data: stealthLinks, refetch: refetchLinks, isLoading: loadingLinks } = trpc.agent.getStealthLinks.useQuery();
  const { data: myBrand, refetch: refetchBrand } = trpc.agent.getMyBrandConfig.useQuery(undefined, { retry: false });
  const { data: affiliateStats, refetch: refetchStats } = trpc.affiliates.getMyStats.useQuery(undefined, { retry: false });
  const { data: crmBoardSummary } = trpc.crm.getBoard.useQuery({ scopeMode: "agency" }, { retry: false });
  const { data: mySubSummary } = trpc.billing.mySubscription.useQuery(undefined, { retry: false });
  const generateAiAvatarMutation = trpc.agent.generateAiAvatar.useMutation();
  const generateSiteProposalMutation = trpc.agent.generateSiteProposalWithJania.useMutation();

  useEffect(() => {
    if (myBrand) {
      const th = (myBrand.themeConfig as any) || {};
      const tl = (myBrand.activeTools as any) || {};
      setAgencyName(th.agencyName || myBrand.name || "");
      setSlogan(th.slogan || "Portafolio Inmobiliario Certificado • Red Colaborativa");
      setSubdomain(myBrand.subdomain || "");
      setCustomLogoUrl(myBrand.customLogoUrl || "");
      if (th.primaryColor) setPrimaryColor(th.primaryColor);
      if (th.secondaryColor) setSecondaryColor(th.secondaryColor);
      if (th.templateStyle) setTemplateStyle(normalizeTemplateStyle(th.templateStyle));
      const rawBrandEmail = th.contactEmail || myBrand.email || "";
      const defaultBrandEmail =
        isAdminUser(myBrand as any) &&
        (!th.contactEmail || rawBrandEmail.toLowerCase() === "vecybienesraices@gmail.com")
          ? VECY_CONTACT_EMAIL
          : rawBrandEmail;
      setContactPhone(th.contactPhone || myBrand.phone || "");
      setContactEmail(defaultBrandEmail);
      setNit(th.nit || "");
      setShowNetworkCatalog(th.showNetworkCatalog !== false);
      setBiography(th.biography || "");
      setHeroTitle(th.heroTitle || "");
      setHeroBannerUrl(th.heroBannerUrl || "");
      setTrustHighlights(Array.isArray(th.trustHighlights) ? th.trustHighlights.slice(0, 3) : []);
      setTiktokUrl(th.tiktokUrl || "");
      setAiAvatarUrl(tl.aiAgentWidget?.avatarUrl || "");
      setAiWhatsappFallback(tl.aiAgentWidget?.whatsappFallback || th.contactPhone || myBrand.phone || "");

      if (tl.agendaPro) {
        setAgendaProEnabled(tl.agendaPro.enabled ?? true);
        setAgendaNotifyEmail(tl.agendaPro.notifyEmail || defaultBrandEmail || "");
        setAgendaNotifyWhatsapp(tl.agendaPro.notifyWhatsapp || th.contactPhone || myBrand.phone || "");
        setAgendaCustomHeader(tl.agendaPro.customHeaderTitle || th.agencyName || "");
      } else {
        setAgendaNotifyEmail(defaultBrandEmail || "");
        setAgendaNotifyWhatsapp(myBrand.phone || "");
      }

      if (tl.aiAgentWidget) {
        const loadedName = tl.aiAgentWidget.agentName || "Sofía";
        setAiWidgetEnabled(tl.aiAgentWidget.enabled ?? true);
        setAiAgentName(loadedName);
        setAiGender(tl.aiAgentWidget.gender || "female");
        setAiPersonality(tl.aiAgentWidget.personality || "profesional");
        setCustomAiIdentityMode(resolveAgentAiPresetId(loadedName) === "otro");
        setAiCustomPrompt(tl.aiAgentWidget.customPrompt || "");
        setAiWelcomeMessage(tl.aiAgentWidget.welcomeMessage || "");
      }
      if (tl.roiCalculator) {
        setRoiCalculatorEnabled(tl.roiCalculator.enabled ?? true);
      }
      if (tl.janiaSemanticSearch || tl.qradorSmartSearch) {
        setJaniaSearchEnabled((tl.janiaSemanticSearch ?? tl.qradorSmartSearch)?.enabled ?? true);
      }
      if (tl.instantValuator) {
        setInstantValuatorEnabled(tl.instantValuator.enabled ?? true);
      }
      if (tl.virtualStaging) {
        setVirtualStagingEnabled(tl.virtualStaging.enabled ?? true);
      }
      if (tl.contractGenerator) {
        setContractGeneratorEnabled(tl.contractGenerator.enabled ?? true);
      }
    }
  }, [myBrand]);

  const updateBrandMutation = trpc.agent.updateBrandConfig.useMutation({
    onSuccess: (res: any) => {
      if (res?.contactOnlySaved) {
        toast.success("Datos de contacto guardados", {
          description: "Tu sitio gratuito conserva el diseño estándar profesional de VECY. Activa Vecy Agente Pro para publicar tu marca propia.",
        });
      } else {
        toast.success("Configuración Guardada", {
          description: "Tu marca, plantillas web y herramientas Pro se actualizaron en tiempo real.",
        });
      }
      refetchBrand();
    },
    onError: (err) => {
      toast.error("Error al guardar configuración", { description: err.message });
    },
  });

  const handleUploadBrandLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) {
      toast.error("Selecciona una imagen PNG, JPG, WebP o SVG menor a 8 MB.");
      return;
    }
    setUploadingBrandLogo(true);
    try {
      const formData = new FormData();
      formData.append("purpose", "brand_logo");
      formData.append("file", file);
      const res = await fetch("/api/janIA/upload?purpose=brand_logo", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Error subiendo imagen");
      const data = await res.json();
      if (data?.fileUrl) {
        setCustomLogoUrl(data.fileUrl);
        toast.success("Logo / foto subida correctamente. Guarda tu configuración para aplicarla.");
      } else {
        throw new Error("URL no recibida");
      }
    } catch {
      toast.error("No se pudo subir la imagen al servidor. Puedes pegar una URL directa.");
    } finally {
      setUploadingBrandLogo(false);
    }
  };

  const handleUploadHeroBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) {
      toast.error("Selecciona una imagen PNG, JPG o WebP menor a 8 MB.");
      return;
    }
    setUploadingHeroBanner(true);
    try {
      const formData = new FormData();
      formData.append("purpose", "hero_banner");
      formData.append("file", file);
      const res = await fetch("/api/janIA/upload?purpose=hero_banner", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Error subiendo portada");
      const data = await res.json();
      if (data?.fileUrl) {
        setHeroBannerUrl(data.fileUrl);
        toast.success("Foto de portada subida. Guarda tu configuración para publicarla.");
      } else {
        throw new Error("URL no recibida");
      }
    } catch {
      toast.error("No se pudo subir la foto de portada. Puedes pegar una URL directa.");
    } finally {
      setUploadingHeroBanner(false);
    }
  };

  const handleGenerateSiteWithJania = async () => {
    const cleanCity = aiBuilderCity.trim();
    if (cleanCity.length < 2) {
      toast.error("Cuéntale a JanIA en qué ciudad o zonas trabajas.");
      return;
    }
    setAiBuilderStatusMsg("JanIA está armando la propuesta de tu sitio web...");
    try {
      const res = await generateSiteProposalMutation.mutateAsync({
        agencyName: agencyName.trim() || undefined,
        cityOrZones: cleanCity,
        specialty: aiBuilderSpecialty,
        stylePreference: aiBuilderStyle,
        tone: aiBuilderTone,
      });
      if (!agencyName.trim() && res.agencyName) setAgencyName(res.agencyName);
      setHeroTitle(res.heroTitle);
      setSlogan(res.slogan);
      setBiography(res.biography);
      setTemplateStyle(res.templateStyle);
      setPrimaryColor(res.primaryColor);
      setSecondaryColor(res.secondaryColor);
      setTrustHighlights(res.trustHighlights || []);
      if (!subdomain.trim() && res.suggestedSubdomain) setSubdomain(res.suggestedSubdomain);
      if (!aiWelcomeMessage.trim() && res.aiWelcomeMessage) setAiWelcomeMessage(res.aiWelcomeMessage);
      const sourceLabel = res.source === "gemini_free" ? "con JanIA" : "con plantilla optimizada";
      setAiBuilderStatusMsg(
        `¡Listo ${sourceLabel}! Aplicamos titular, eslogan, biografía, plantilla, colores y 3 pilares de confianza en tu Vista Previa.`,
      );
      toast.success("¡JanIA armó tu propuesta de sitio web!", {
        description: "Revisa la Vista Previa en Vivo abajo, edita lo que quieras y pulsa Guardar.",
      });
    } catch (err: any) {
      const msg = err?.message || "No se pudo generar la propuesta ahora. Intenta nuevamente.";
      setAiBuilderStatusMsg(msg);
      toast.error("No se pudo generar la propuesta", { description: msg });
    }
  };

  const handleSaveBrandAndTools = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    updateBrandMutation.mutate({
      subdomain,
      customLogoUrl: customLogoUrl || null,
      phone: contactPhone,
      email: contactEmail,
      themeConfig: {
        agencyName,
        slogan,
        primaryColor,
        secondaryColor,
        templateStyle,
        contactPhone,
        contactEmail,
        nit,
        biography,
        heroTitle,
        heroBannerUrl,
        trustHighlights: trustHighlights.map((t) => t.trim()).filter(Boolean).slice(0, 3),
        tiktokUrl,
        showNetworkCatalog,
      },
      activeTools: {
        agendaPro: {
          enabled: agendaProEnabled,
          notifyEmail: agendaNotifyEmail,
          notifyWhatsapp: agendaNotifyWhatsapp,
          requireIdentityVerification: true,
          customHeaderTitle: agendaCustomHeader || agencyName,
        },
        aiAgentWidget: {
          enabled: aiWidgetEnabled,
          agentName: aiAgentName,
          gender: aiGender,
          personality: aiPersonality,
          customPrompt: aiCustomPrompt,
          welcomeMessage: aiWelcomeMessage,
          avatarUrl: aiAvatarUrl || undefined,
          whatsappFallback: aiWhatsappFallback || undefined,
        },
        roiCalculator: {
          enabled: roiCalculatorEnabled,
          defaultInterestRateEA: 11.5,
        },
        janiaSemanticSearch: {
          enabled: janiaSearchEnabled,
          allowCollaborativeNetwork: true,
        },
        instantValuator: {
          enabled: instantValuatorEnabled,
          captureOwnerLeads: true,
        },
        virtualStaging: {
          enabled: virtualStagingEnabled,
          defaultStyle: "modern-scandinavian",
        },
        contractGenerator: {
          enabled: contractGeneratorEnabled,
          includeDigitalSeal: true,
        },
      },
    });
  };

  const claimMutation = trpc.agent.claimProperty.useMutation({
    onSuccess: () => {
      toast.success("Inmueble Captado", { description: "Ahora eres el Captador Oficial. Genera tu enlace blindado." });
      refetchProps(); refetchAvailable();
    }
  });

  const deletePropertyMutation = trpc.properties.delete.useMutation({
    onSuccess: () => {
      toast.success("Inmueble eliminado correctamente");
      refetchProps();
      refetchLinks();
      refetchStats();
    },
    onError: (err) => {
      toast.error("No se pudo eliminar el inmueble", { description: err.message });
    }
  });

  const toggleBolsaMutation = trpc.bolsaPilot.toggleMyPropertyBolsa.useMutation({
    onSuccess: (res) => {
      toast.success(
        res.bolsaEnabled
          ? "Bolsa Colaborativa activada en este inmueble (hasta 7 promotores)"
          : "Bolsa Colaborativa pausada en este inmueble",
      );
      refetchProps();
    },
    onError: (err) => {
      toast.error("No se pudo actualizar Bolsa Colaborativa", { description: err.message });
    }
  });

  const generateLinkMutation = trpc.agent.generateStealthLink.useMutation({
    onSuccess: () => {
      toast.success("Enlace Con Sensor Generado", { description: "Ya puedes compartirlo con Marca Propia o Marca Blanca Neutra." });
      refetchLinks();
      refetchStats();
    }
  });

  const createPropertyMutation = trpc.properties.create.useMutation({
    onSuccess: () => {
      toast.success("Inmueble Publicado", { description: "El inmueble ha sido agregado a tu catálogo y a la tienda con sus fichas listas." });
      refetchProps();
      setActiveTab("properties");
      setFormName("");
      setFormDescription("");
      setFormPrice("");
      setFormZone("");
      setFormNeighborhood("");
      setFormBedrooms(0);
      setFormBathrooms(0);
      setFormGarages(0);
      setFormAreaTotal("");
      setFormIsAmoblado(false);
      setPublishText("");
      setPublishUrl("");
    },
    onError: (err) => {
      toast.error("Error al publicar", { description: err.message });
    }
  });

  const parseTextMutation = trpc.properties.parseText.useMutation({
    onSuccess: (data) => {
      if (data) {
        if (data.name) setFormName(data.name);
        if (data.description) setFormDescription(data.description);
        if (data.propertyType) setFormPropertyType(data.propertyType);
        if (data.transactionType) setFormTransactionType(data.transactionType);
        if (data.price) setFormPrice(data.price);
        if (data.city) setFormCity(data.city);
        if (data.zone) setFormZone(data.zone);
        if (data.addressNeighborhood) setFormNeighborhood(data.addressNeighborhood);
        if (data.bedrooms !== undefined && data.bedrooms !== null) setFormBedrooms(Number(data.bedrooms));
        if (data.bathrooms !== undefined && data.bathrooms !== null) setFormBathrooms(Number(data.bathrooms));
        if (data.garages !== undefined && data.garages !== null) setFormGarages(Number(data.garages));
        if (data.stratum !== undefined && data.stratum !== null) setFormStratum(Number(data.stratum));
        if (data.areaTotal) setFormAreaTotal(String(data.areaTotal));
        if (data.isAmoblado !== undefined && data.isAmoblado !== null) setFormIsAmoblado(Boolean(data.isAmoblado));
        
        toast.success("Autocompletado Exitoso", { description: "JanIA ha estructurado y llenado los campos." });
      }
    },
    onError: (err) => {
      toast.error("Error de análisis", { description: err.message });
    }
  });

  const scrapeUrlMutation = trpc.janIA.extractFromLink.useMutation({
    onSuccess: (res) => {
      if (res && res.success && res.data) {
        const d = res.data;
        const nameVal = d.name || d.titulo;
        if (nameVal) setFormName(nameVal);

        const descVal = d.description || d.descripcion;
        if (descVal) setFormDescription(descVal);

        const priceVal = d.price || d.precio;
        if (priceVal) {
          const priceClean = String(priceVal).replace(/\D/g, "");
          setFormPrice(priceClean);
        }

        const bedroomsVal = d.bedrooms !== undefined && d.bedrooms !== null ? d.bedrooms : d.habitaciones;
        if (bedroomsVal !== undefined && bedroomsVal !== null) setFormBedrooms(Number(bedroomsVal));

        const bathroomsVal = d.bathrooms !== undefined && d.bathrooms !== null ? d.bathrooms : d.banos;
        if (bathroomsVal !== undefined && bathroomsVal !== null) setFormBathrooms(Number(bathroomsVal));

        const garagesVal = d.garages !== undefined && d.garages !== null ? d.garages : d.parqueaderos;
        if (garagesVal !== undefined && garagesVal !== null) setFormGarages(Number(garagesVal));

        const areaVal = d.areaTotal || d.area;
        if (areaVal) setFormAreaTotal(String(areaVal));

        const stratumVal = d.stratum !== undefined && d.stratum !== null ? d.stratum : d.estrato;
        if (stratumVal !== undefined && stratumVal !== null) setFormStratum(Number(stratumVal));

        const neighborhoodVal = d.addressNeighborhood || d.barrio;
        if (neighborhoodVal) setFormNeighborhood(neighborhoodVal);

        const cityVal = d.city || d.ciudad;
        if (cityVal) setFormCity(cityVal);

        const zoneVal = d.zone || d.sector;
        if (zoneVal) setFormZone(zoneVal);

        const typeVal = d.propertyType;
        if (typeVal) setFormPropertyType(typeVal);

        const transVal = d.transactionType;
        if (transVal) setFormTransactionType(transVal === "arriendo" ? "arriendo" : "venta");

        const amobladoVal = d.isAmoblado;
        if (amobladoVal !== undefined && amobladoVal !== null) setFormIsAmoblado(Boolean(amobladoVal));
        
        toast.success("Enlace Escaneado", { description: "Datos del inmueble extraídos con éxito." });
      }
    },
    onError: (err) => {
      toast.error("Error al escanear link", { description: err.message });
    }
  });

  const handleCopyUrl = (fullPath: string, keyId: string, label: string) => {
    const url = fullPath.startsWith("http") ? fullPath : `${window.location.origin}${fullPath}`;
    navigator.clipboard.writeText(url);
    setCopiedToken(keyId);
    setTimeout(() => setCopiedToken(null), 3000);
    toast.success(`${label} copiado al portapapeles`, { description: url });
  };

  const handlePublishSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName || !formPrice || !formZone) {
      toast.error("Faltan campos obligatorios", { description: "Por favor indica un título, precio y zona/localidad." });
      return;
    }
    createPropertyMutation.mutate({
      name: formName,
      description: formDescription,
      propertyType: formPropertyType,
      transactionType: formTransactionType,
      price: formPrice,
      city: formCity,
      zone: formZone,
      addressNeighborhood: formNeighborhood,
      bedrooms: formBedrooms || null,
      bathrooms: formBathrooms || null,
      garages: formGarages || null,
      stratum: formStratum || null,
      areaTotal: formAreaTotal || null,
      isAmoblado: formIsAmoblado,
    });
  };

  const dashboardModules: Array<{
    id: DashboardModuleId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    defaultTab: DashboardTab;
    subTabs: Array<{ id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }>;
  }> = [
    {
      id: "inmuebles",
      label: "Inmuebles",
      icon: BarChart3,
      count: myProperties?.length,
      defaultTab: "properties",
      subTabs: [
        { id: "properties", label: "Mis Inmuebles & Fichas", icon: BarChart3, count: myProperties?.length },
        { id: "claim", label: "Captar de la Red", icon: Plus },
        { id: "publish", label: "Subir por Link / IA", icon: Sparkles },
      ],
    },
    {
      id: "crm_suite",
      label: "CRM & Correos",
      icon: Users,
      count: crmBoardSummary?.kpis?.totalLeads,
      defaultTab: "crm",
      subTabs: [
        { id: "crm", label: "Tablero CRM Kanban", icon: Users, count: crmBoardSummary?.kpis?.totalLeads },
        { id: "email_automation", label: "Correos Certificados", icon: Mail },
      ],
    },
    {
      id: "sitio_ia",
      label: "Mi Sitio & Agente IA",
      icon: Palette,
      defaultTab: "branding",
      subTabs: [
        { id: "branding", label: "Personalizar Sitio (4 Plantillas)", icon: Palette },
        { id: "pro_tools", label: "Configurar Agente IA", icon: Bot },
      ],
    },
    {
      id: "bolsa_suite",
      label: "Bolsa & Ganancias",
      icon: Zap,
      count: affiliateStats?.vPoints,
      defaultTab: "links",
      subTabs: [
        { id: "links", label: "Enlaces Compartidos", icon: Zap, count: stealthLinks?.length },
        { id: "analytics", label: "Puntos y Métricas", icon: TrendingUp, count: affiliateStats?.vPoints },
      ],
    },
    {
      id: "legal_alertas",
      label: "Legal, Alertas & Pagos",
      icon: FileCheck2,
      defaultTab: "legal_suite",
      subTabs: [
        { id: "legal_suite", label: "Suite Legal SaaS", icon: FileCheck2 },
        { id: "alerts", label: "Alertas WhatsApp", icon: ShieldCheck },
        { id: "billing", label: "Mi Plan y Pagos", icon: Sparkles },
      ],
    },
  ];

  const activeModule =
    dashboardModules.find((m) => m.subTabs.some((s) => s.id === activeTab)) || dashboardModules[0];

  const handleModuleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const total = dashboardModules.length;
    let nextIndex = -1;
    if (e.key === "ArrowRight") nextIndex = (currentIndex + 1) % total;
    else if (e.key === "ArrowLeft") nextIndex = (currentIndex - 1 + total) % total;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = total - 1;
    if (nextIndex >= 0) {
      e.preventDefault();
      const target = dashboardModules[nextIndex];
      setActiveTab(target.defaultTab);
      const nextBtn = document.getElementById(`vecy-module-tab-${target.id}`);
      nextBtn?.focus();
    }
  };

  const mySiteSlug = subdomain || (myBrand?.id ? String(myBrand.id) : "");
  const hasCustomWebsiteAccess =
    Boolean(mySubSummary?.entitlements?.plan?.customWebsiteEnabled) || isAdminUser(myBrand as any);
  const hasAiAgentAccess =
    Number(mySubSummary?.entitlements?.plan?.maxAiMessagesMonth || 0) > 0 || isAdminUser(myBrand as any);
  const sitePreviewPath =
    hasCustomWebsiteAccess && subdomain ? `/@${subdomain}` : mySiteSlug ? `/s/${mySiteSlug}` : "";

  const jumpToTab = (tab: DashboardTab, anchorId?: string) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        const el = anchorId ? document.getElementById(anchorId) : null;
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  const TEMPLATE_CARDS: Array<{
    value: CanonicalVecyTemplateStyle;
    label: string;
    desc: string;
    bg: string;
    headerBg: string;
    cardBg: string;
    textCol: string;
  }> = [
    {
      value: "vecy-executive",
      label: "VECY Ejecutiva",
      desc: "Oscura de lujo con acentos metálicos y alto contraste.",
      bg: "#09090b",
      headerBg: "#121216",
      cardBg: "#18181c",
      textCol: "#ffffff",
    },
    {
      value: "vecy-editorial",
      label: "VECY Autor",
      desc: "Estilo editorial de galería, amplio y sofisticado.",
      bg: "#0c0a09",
      headerBg: "#161311",
      cardBg: "#1c1917",
      textCol: "#fafaf9",
    },
    {
      value: "vecy-minimal",
      label: "VECY Minimal",
      desc: "Fondo claro luminoso, limpio y súper legible.",
      bg: "#fafafa",
      headerBg: "#ffffff",
      cardBg: "#ffffff",
      textCol: "#18181b",
    },
    {
      value: "vecy-crystal",
      label: "VECY Cristal",
      desc: "Estética translúcida moderna con destellos de marca.",
      bg: "#070b14",
      headerBg: "#111827",
      cardBg: "#1f2937aa",
      textCol: "#f8fafc",
    },
  ];

  return (
    <div className="min-h-screen bg-transparent text-foreground relative overflow-x-clip flex flex-col">
      <NetworkBackground />
      <Navbar />

      <main id="main-content" className="relative z-10 flex-1 pt-24 pb-16 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto animate-fade-in">

          {/* ===== HEADER LIMPIO (2 ACCIONES CLARAS) ===== */}
          <div className="mb-7 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-center glow-gold-sm">
                  <Shield className="w-4 h-4 text-primary" />
                </div>
                <span className="text-xs font-bold text-muted-foreground uppercase tracking-[0.2em]">
                  Plan Actual · {mySubSummary?.entitlements?.plan?.name || "Vecy Semilla (Gratis)"}
                </span>
              </div>
              <h1 className="page-header-gold text-3xl md:text-5xl font-black tracking-tight">
                MI PANEL VECY
              </h1>
              <p className="text-muted-foreground mt-2 max-w-2xl text-sm">
                Gestiona tus inmuebles, clientes CRM, tu sitio web con Agente IA y tus ganancias en la Bolsa Colaborativa desde un solo lugar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEditingProperty(null);
                  setIsUnifiedModalOpen(true);
                }}
                className="btn-gold px-5 py-3 text-xs font-black uppercase tracking-widest flex items-center gap-2 shadow-xl cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-black" />
                <span>+ Publicar / Importar</span>
              </button>

              {sitePreviewPath ? (
                <a
                  href={sitePreviewPath}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-3 rounded-xl bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/45 hover:border-[#d4af37] text-[#fcf6ba] text-xs font-black uppercase tracking-wider flex items-center gap-2"
                >
                  <ExternalLink className="w-4 h-4 text-[#d4af37]" />
                  <span>{hasCustomWebsiteAccess ? "Ver Mi Sitio Web" : "Ver Mi Sitio Gratis"}</span>
                </a>
              ) : (
                <a
                  href="/planes"
                  className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2"
                >
                  <Globe className="w-4 h-4 text-primary" />
                  <span>Ver Planes</span>
                </a>
              )}
            </div>
          </div>

          <div className="separator-gold mb-6" />

          {/* ===== STAT PILLS (LENGUAJE HUMANO) ===== */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mb-7">
            {[
              { label: "Inmuebles Activos", value: myProperties?.length ?? "0" },
              { label: "Enlaces Compartidos", value: stealthLinks?.length ?? "0" },
              { label: "Puntos de Bolsa", value: affiliateStats?.vPoints ?? myBrand?.vPoints ?? 0 },
              { label: "Lecturas / Fichas PDF", value: (affiliateStats?.engagedReads || 0) + (affiliateStats?.pdfDownloads || 0) },
              { label: "Clientes Registrados", value: affiliateStats?.leadsAnchored ?? 0 },
            ].map((stat) => (
              <div key={stat.label} className="panel-card px-4 py-3.5 flex flex-col">
                <span className="text-2xl sm:text-3xl font-black text-primary">{stat.value}</span>
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1 font-bold">{stat.label}</span>
              </div>
            ))}
          </div>

          {/* ===== 5 MÓDULOS PRINCIPALES (UNA SOLA FILA ACCESIBLE) ===== */}
          <div
            role="tablist"
            aria-label="Módulos de Mi Panel VECY"
            className="vecy-tablist-scroll gap-1.5 mb-4 p-1.5 bg-card rounded-2xl border border-border"
          >
            {dashboardModules.map((mod, idx) => {
              const Icon = mod.icon;
              const isSelected = activeModule.id === mod.id;
              return (
                <button
                  key={mod.id}
                  id={`vecy-module-tab-${mod.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  onKeyDown={(e) => handleModuleKeyDown(e, idx)}
                  onClick={() => setActiveTab(mod.defaultTab)}
                  className={`vecy-tab-item flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-colors duration-200 cursor-pointer ${
                    isSelected
                      ? "panel-tab-active shadow-[0_0_15px_rgba(191,149,63,0.25)]"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{mod.label}</span>
                  {mod.count !== undefined && (
                    <span className={`ml-0.5 px-2 py-0.5 rounded-full text-[10px] ${isSelected ? "bg-black/20" : "bg-muted"}`}>
                      {mod.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* ===== SUB-SECCIONES CONTEXTUALES DEL MÓDULO ACTIVO ===== */}
          {activeModule.subTabs.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 mb-7 pb-3 border-b border-border/70">
              <div className="flex flex-wrap items-center gap-2">
                {activeModule.subTabs.map((sub) => {
                  const SubIcon = sub.icon;
                  const isSubActive = activeTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      aria-pressed={isSubActive}
                      onClick={() => setActiveTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                        isSubActive
                          ? "bg-primary/15 text-primary border-primary/50"
                          : "bg-secondary/40 text-muted-foreground border-transparent hover:text-foreground hover:bg-secondary"
                      }`}
                    >
                      <SubIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{sub.label}</span>
                      {sub.count !== undefined && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/25">
                          {sub.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {activeTab === "crm" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("email_automation")}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Redactar Correo</span>
                </button>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 1: MIS INMUEBLES & DESCARGA DE FICHAS (CON MARCA Y NEUTRAS)    */}
          {/* ══════════════════════════════════════════════════════════════════ */}

          {activeTab === "properties" && (() => {
            const filteredMyProperties = (myProperties || []).filter((p) =>
              matchesPropertyAdminSearch(p as any, propertySearch)
            );
            return (
            <div className="space-y-5 animate-fade-in">
              {(myProperties?.length ?? 0) > 0 && (
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={propertySearch}
                      onChange={(e) => setPropertySearch(e.target.value)}
                      placeholder="Buscar en Mis Inmuebles por ID (#7731), código (ID-BOG-...), título o barrio..."
                      className="w-full input-vecy rounded-xl pl-10 pr-4 py-2.5 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProperty(null);
                      setIsUnifiedModalOpen(true);
                    }}
                    className="btn-gold px-5 py-2.5 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Publicar Inmueble</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {loadingProps ? (
                Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-72 rounded-2xl bg-card" />)
              ) : myProperties?.length === 0 ? (
                <div className="col-span-full py-16 text-center panel-card space-y-4">
                  <Search className="w-12 h-12 mx-auto text-muted-foreground opacity-50" />
                  <p className="text-muted-foreground font-semibold">No tienes inmuebles propios subidos todavía.</p>
                  <div className="flex justify-center gap-3">
                    <button
                      onClick={() => setIsUnifiedModalOpen(true)}
                      className="btn-gold px-6 py-3 text-xs font-black uppercase tracking-wider"
                    >
                      + Subir Mi Primer Inmueble con IA
                    </button>
                    <button
                      onClick={() => setActiveTab("claim")}
                      className="btn-gold-outline px-6 py-3 text-xs font-bold uppercase tracking-wider"
                    >
                      Captar Inmuebles de la Red
                    </button>
                  </div>
                </div>
              ) : filteredMyProperties.length === 0 ? (
                <div className="col-span-full py-12 text-center panel-card space-y-2">
                  <p className="text-muted-foreground font-semibold">No hay inmuebles tuyos que coincidan con "{propertySearch}".</p>
                  <button
                    type="button"
                    onClick={() => setPropertySearch("")}
                    className="text-xs text-[#d4af37] hover:underline font-bold"
                  >
                    Ver todos mis inmuebles
                  </button>
                </div>
              ) : (
                filteredMyProperties.map(prop => (
                  <div key={prop.id} className="panel-card p-0 overflow-hidden group flex flex-col justify-between">
                    <div>
                      <div className="h-1.5 bg-gradient-to-r from-primary via-accent to-primary opacity-80" />
                      <div className="p-6">
                        <div className="flex justify-between items-start mb-3 gap-2">
                          <span className="badge-gold">Captador Oficial</span>
                          <span className="text-[11px] font-mono text-muted-foreground text-right">
                            ID #{prop.id} · {getDisplayPropertyRefCode(prop as any)}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-foreground mb-1 line-clamp-2">{prop.name}</h3>
                        <p className="text-xs text-muted-foreground mb-3">{prop.addressNeighborhood || prop.zone}, {prop.city || "Bogotá"}</p>
                        <p className="text-2xl font-black text-primary mb-4">
                          ${Number(prop.price).toLocaleString("es-CO")} COP
                        </p>
                      </div>
                    </div>

                    <div className="p-6 pt-0 space-y-2">
                      {/* Botones directos de Ficha Técnica Con Marca vs Marca Blanca Neutra */}
                      <div className="grid grid-cols-2 gap-2">
                        <a
                          href={`/ficha/${prop.id}?mode=branded${myBrand?.id ? `&agentId=${myBrand.id}` : ""}&studio=1`}
                          target="_blank"
                          rel="noreferrer"
                          className="py-2.5 px-3 rounded-xl bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/45 hover:border-[#d4af37] text-[#fcf6ba] text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                          title="Abrir Brochure PDF con Tu Marca, Logo y Colores"
                        >
                          <Palette className="w-3.5 h-3.5 text-[#d4af37]" />
                          <span>PDF Mi Marca</span>
                        </a>

                        <a
                          href={`/ficha/${prop.id}?mode=neutral&studio=1`}
                          target="_blank"
                          rel="noreferrer"
                          className="py-2.5 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/15 text-zinc-200 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                          title="Abrir Brochure PDF 100% Neutro Sin Contactos ni Colores para Terceros"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>PDF Sin Marca</span>
                        </a>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => {
                            setEditingProperty(prop);
                            setIsUnifiedModalOpen(true);
                          }}
                          className="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                        >
                          Editar Fotos / Datos
                        </button>

                        <button
                          onClick={() => generateLinkMutation.mutate({ propertyId: prop.id })}
                          disabled={generateLinkMutation.isPending}
                          className="btn-gold py-2 px-3 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Crear Link Sensor</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={toggleBolsaMutation.isPending}
                        onClick={() =>
                          toggleBolsaMutation.mutate({
                            propertyId: prop.id,
                            enabled: !(prop as any).bolsaEnabled,
                          })
                        }
                        className={`w-full py-2 px-3 rounded-xl border text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          (prop as any).bolsaEnabled !== false
                            ? "bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/35 text-emerald-300"
                            : "bg-zinc-800 hover:bg-zinc-700 border-white/15 text-zinc-300"
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          Bolsa 40/10/10/40: {(prop as any).bolsaEnabled !== false ? "Activa" : "Pausada"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={deletePropertyMutation.isPending}
                        onClick={() => {
                          if (confirm(`¿Eliminar "${prop.name}" (ID #${prop.id})? Esta acción no se puede deshacer.`)) {
                            deletePropertyMutation.mutate({ id: prop.id });
                          }
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 hover:text-red-200 text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar Inmueble</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
              </div>
            </div>
            );
          })()}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 2: MI SITIO & MARCA (INFRAESTRUCTURA MARCA BLANCA VECY)         */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "branding" && (
            <form id="branding-editor-section" onSubmit={handleSaveBrandAndTools} className="panel-card p-6 sm:p-8 space-y-8 animate-fade-in">
              {!hasCustomWebsiteAccess && (
                <div className="rounded-2xl border border-[#d4af37]/45 bg-[#d4af37]/10 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#fcf6ba]">
                      <Sparkles className="w-3.5 h-3.5 text-[#d4af37]" />
                      Modo Vista Previa Interactiva — Plan Vecy Semilla (Gratis)
                    </span>
                    <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                      Aquí puedes probar libremente las <strong>4 plantillas</strong>, colores, logo y marca en tiempo real para vivir la experiencia completa. Tu sitio gratuito activo mantiene el <strong>diseño estándar profesional de VECY</strong> (elegante y 100 % legible). Para guardar y publicar tu marca propia (<code>/@tu-marca</code>), activa <strong>Vecy Agente Pro</strong>.
                    </p>
                  </div>
                  <a
                    href="/planes"
                    className="btn-gold px-5 py-3 text-xs font-black uppercase tracking-widest shrink-0 text-center"
                  >
                    Ver Planes y Activar Pro
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
                <div>
                  <div className="flex items-center gap-2.5">
                    <Palette className="w-6 h-6 text-primary" />
                    <h2 className="text-2xl font-black text-foreground">
                      Infraestructura de Marca Propia & 4 Plantillas Web
                    </h2>
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">
                    Personaliza los colores, logo y plantilla de tu agencia. Se aplicarán automáticamente a tu Micro-Sitio Web y a todas las Fichas Técnicas PDF que descargues en modo "Con Marca".
                  </p>
                </div>

                {sitePreviewPath && (
                  <div className="flex items-center gap-2 bg-secondary/60 px-4 py-2.5 rounded-xl border border-primary/30">
                    <span className="text-xs text-muted-foreground">Tu Sitio Activo:</span>
                    <code className="text-xs font-mono text-primary font-bold">{sitePreviewPath}</code>
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(sitePreviewPath, "mysite", "Enlace de tu Sitio Web")}
                      className="p-1.5 rounded-lg bg-primary/20 text-primary hover:bg-primary/30 cursor-pointer"
                    >
                      {copiedToken === "mysite" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Asistente Rápido: Armar mi sitio con JanIA en 15 segundos ($0 COP) */}
              <div className="rounded-2xl border border-[#d4af37]/40 bg-gradient-to-br from-[#d4af37]/12 via-[#0d0d11]/90 to-[#0a0a0e]/95 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#fcf6ba]">
                      <Wand2 className="w-3.5 h-3.5 text-[#d4af37]" />
                      Asistente gratuito sobre las 4 plantillas
                    </span>
                    <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                      Dinos tu ciudad y especialidad y JanIA redacta tu <strong>titular, eslogan, biografía, 3 pilares de confianza</strong> y te sugiere plantilla y colores armónicos con alto contraste.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="btn-jania-site-builder"
                    aria-expanded={aiBuilderOpen}
                    onClick={() => setAiBuilderOpen((v) => !v)}
                    className="btn-gold px-5 py-3 text-xs font-black uppercase tracking-wider shrink-0 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>{aiBuilderOpen ? "Cerrar asistente" : "Armar mi sitio con JanIA en 15 segundos"}</span>
                  </button>
                </div>

                {aiBuilderOpen && (
                  <div className="pt-4 border-t border-white/10 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="space-y-1.5 lg:col-span-2">
                        <label htmlFor="ai-builder-city" className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider block">
                          Ciudad o zonas donde trabajas *
                        </label>
                        <input
                          id="ai-builder-city"
                          type="text"
                          placeholder="Ej: Bogotá (Cedritos, Colina, Chicó) y Chía"
                          value={aiBuilderCity}
                          onChange={(e) => setAiBuilderCity(e.target.value)}
                          className="w-full bg-black/70 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-zinc-400 outline-none focus:border-[#d4af37]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="ai-builder-specialty" className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider block">
                          Especialidad
                        </label>
                        <select
                          id="ai-builder-specialty"
                          value={aiBuilderSpecialty}
                          onChange={(e) => setAiBuilderSpecialty(e.target.value)}
                          className="w-full bg-black/70 border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#d4af37]"
                        >
                          <option value="residencial">Vivienda familiar</option>
                          <option value="lujo">Lujo y alto perfil</option>
                          <option value="arriendos">Arriendos ágiles</option>
                          <option value="comercial">Locales, oficinas y bodegas</option>
                          <option value="rural">Fincas, lotes y campestre</option>
                          <option value="inversion">Inversión y rentabilidad</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="ai-builder-tone" className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider block">
                          Tono de marca
                        </label>
                        <select
                          id="ai-builder-tone"
                          value={aiBuilderTone}
                          onChange={(e) => setAiBuilderTone(e.target.value as any)}
                          className="w-full bg-black/70 border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#d4af37]"
                        >
                          <option value="ejecutivo">Ejecutivo y confiable</option>
                          <option value="cercano">Cercano y familiar</option>
                          <option value="lujo">Editorial de lujo</option>
                          <option value="moderno">Moderno y ágil</option>
                        </select>
                      </div>

                      <div className="space-y-1.5 md:col-span-2 lg:col-span-2">
                        <label htmlFor="ai-builder-style" className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider block">
                          Preferencia de plantilla
                        </label>
                        <select
                          id="ai-builder-style"
                          value={aiBuilderStyle}
                          onChange={(e) => setAiBuilderStyle(e.target.value as any)}
                          className="w-full bg-black/70 border border-white/15 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-[#d4af37]"
                        >
                          <option value="auto">Que JanIA elija la mejor plantilla</option>
                          <option value="vecy-executive">VECY Ejecutiva (oscura metálica)</option>
                          <option value="vecy-editorial">VECY Autor (editorial de galería)</option>
                          <option value="vecy-minimal">VECY Minimal (fondo claro luminoso)</option>
                          <option value="vecy-crystal">VECY Cristal (moderna translúcida)</option>
                        </select>
                      </div>

                      <div className="md:col-span-2 lg:col-span-2 flex items-end justify-end">
                        <button
                          type="button"
                          data-testid="btn-run-jania-site-builder"
                          disabled={generateSiteProposalMutation.isPending}
                          onClick={handleGenerateSiteWithJania}
                          className="btn-gold w-full sm:w-auto px-6 py-2.5 text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {generateSiteProposalMutation.isPending ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Armando propuesta...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4" />
                              <span>Generar propuesta ahora</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div role="status" aria-live="polite" className="min-h-[18px] text-xs text-emerald-300 font-medium">
                      {aiBuilderStatusMsg}
                    </div>
                  </div>
                )}
              </div>

              {/* Galería Visual de las 4 Plantillas Web */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-black text-foreground uppercase tracking-wider">
                    Elige tu Plantilla Web (4 diseños profesionales disponibles)
                  </label>
                  <span className="text-[11px] text-primary font-semibold">
                    Seleccionada: {TEMPLATE_CARDS.find((t) => t.value === templateStyle)?.label || "VECY Ejecutiva"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {TEMPLATE_CARDS.map((tpl) => {
                    const isSelected = templateStyle === tpl.value;
                    const tplLight = tpl.value === "vecy-minimal";
                    return (
                      <button
                        key={tpl.value}
                        type="button"
                        onClick={() => setTemplateStyle(tpl.value)}
                        className={`rounded-2xl border p-3 text-left transition-all cursor-pointer flex flex-col gap-2.5 ${
                          isSelected
                            ? "border-[#d4af37] bg-[#d4af37]/10 ring-1 ring-[#d4af37]/60"
                            : "border-white/10 bg-[#0d0d10] hover:border-[#bf953f]/50"
                        }`}
                      >
                        {/* Miniatura visual */}
                        <div
                          className="w-full h-24 rounded-xl overflow-hidden border border-white/10 flex flex-col justify-between p-2"
                          style={{ backgroundColor: tpl.bg }}
                        >
                          <div
                            className="h-4 rounded-md flex items-center justify-between px-1.5 border border-white/10"
                            style={{ backgroundColor: tpl.headerBg }}
                          >
                            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: primaryColor }} />
                            <span className="w-8 h-1.5 rounded-full" style={{ backgroundColor: primaryColor, opacity: 0.9 }} />
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {[0, 1, 2].map((idx) => (
                              <div
                                key={idx}
                                className={`h-10 rounded-md border ${tplLight ? "border-zinc-300" : "border-white/15"}`}
                                style={{ backgroundColor: tpl.cardBg }}
                              >
                                <div className="h-4 rounded-t-md opacity-80" style={{ backgroundColor: primaryColor }} />
                              </div>
                            ))}
                          </div>
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-foreground">{tpl.label}</span>
                            {isSelected && (
                              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-[#d4af37] text-black">
                                Activa
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">{tpl.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Vista Previa en Vivo del Sitio Web */}
              {(() => {
                const isPreviewLight = templateStyle === "vecy-minimal";
                const isPreviewCrystal = templateStyle === "vecy-crystal";
                const hasPreviewBanner = Boolean(heroBannerUrl.trim());
                const previewDarkText = isPreviewLight && !hasPreviewBanner;
                const previewTextOnPrimary = pickReadableTextColor(primaryColor);
                const previewAccent =
                  computeContrastRatio(primaryColor, previewDarkText ? "#fafafa" : "#0b0b0e") >= 4.5
                    ? primaryColor
                    : (previewDarkText ? "#92400e" : "#f5d061");
                const displayAgency = agencyName.trim() || myBrand?.name || "Tu Marca Inmobiliaria";
                const displaySlogan = slogan.trim() || "Portafolio Inmobiliario Certificado • Asesoría Personalizada";
                const visibleHighlights = trustHighlights.map((t) => t.trim()).filter(Boolean).slice(0, 3);
                return (
                  <div className="rounded-2xl border border-white/15 overflow-hidden bg-[#09090b]">
                    <div className="px-4 py-2 bg-[#141418] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 text-zinc-300 font-mono">
                        <Globe className="w-3.5 h-3.5 text-[#d4af37]" />
                        <span>vecygroup.com/{subdomain ? `@${subdomain}` : `s/${mySiteSlug || "tu-marca"}`}</span>
                      </div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#fcf6ba]">
                        Vista Previa en Vivo · {TEMPLATE_CARDS.find((t) => t.value === templateStyle)?.label}
                      </span>
                    </div>
                    <div
                      className="p-5 sm:p-6 relative overflow-hidden"
                      style={{
                        background: isPreviewLight
                          ? `radial-gradient(circle at top right, ${primaryColor}22 0%, #fafafa 60%, #f4f4f5 100%)`
                          : isPreviewCrystal
                            ? `radial-gradient(circle at top left, ${primaryColor}35 0%, ${secondaryColor} 58%, #070b14 100%)`
                            : `radial-gradient(circle at top right, ${primaryColor}30 0%, ${secondaryColor} 68%, #09090b 100%)`,
                      }}
                    >
                      {hasPreviewBanner && (
                        <>
                          <img
                            src={heroBannerUrl}
                            alt={`Vista previa portada de ${displayAgency}`}
                            className="absolute inset-0 w-full h-full object-cover object-center"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0"
                            style={{
                              background: `linear-gradient(180deg, rgba(9,9,11,0.58) 0%, rgba(9,9,11,0.74) 70%, ${secondaryColor}ee 100%)`,
                            }}
                          />
                        </>
                      )}
                      <div className="relative z-10 flex items-center justify-between gap-3 pb-4 border-b border-white/15">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {customLogoUrl ? (
                            <img src={customLogoUrl} alt={displayAgency} className="w-9 h-9 rounded-lg object-contain bg-black/50 p-0.5 shrink-0" />
                          ) : (
                            <div
                              className="w-9 h-9 rounded-lg flex items-center justify-center font-black text-xs shrink-0"
                              style={{ backgroundColor: primaryColor, color: previewTextOnPrimary }}
                            >
                              {displayAgency.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className={`text-sm font-black truncate ${previewDarkText ? "text-zinc-900" : "text-white"}`}>
                              {displayAgency}
                            </p>
                            <p className={`text-[10px] truncate ${previewDarkText ? "text-zinc-600" : "text-zinc-200"}`}>
                              {displaySlogan}
                            </p>
                          </div>
                        </div>
                        <span
                          className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider shrink-0"
                          style={{ backgroundColor: primaryColor, color: previewTextOnPrimary }}
                        >
                          Agenda Pro
                        </span>
                      </div>

                      <div className="relative z-10 mt-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                        <div className="md:col-span-2 space-y-2.5">
                          <h3 className={`text-lg sm:text-xl font-black leading-tight ${previewDarkText ? "text-zinc-900" : "text-white"}`}>
                            {heroTitle.trim() ? (
                              heroTitle.trim()
                            ) : (
                              <>
                                Encuentra tu próximo inmueble con{" "}
                                <span style={{ color: previewAccent }}>{displayAgency}</span>
                              </>
                            )}
                          </h3>
                          <p className={`text-xs ${previewDarkText ? "text-zinc-600" : "text-zinc-200"}`}>
                            {biography.trim() || "Descarga fichas técnicas personalizadas y agenda visitas con validación de seguridad."}
                          </p>
                          {visibleHighlights.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {visibleHighlights.map((item, idx) => (
                                <span
                                  key={`${idx}-${item}`}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    previewDarkText
                                      ? "bg-white border-zinc-300 text-zinc-800"
                                      : "bg-black/45 border-white/20 text-zinc-100"
                                  }`}
                                >
                                  ✓ {item}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span
                              className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider"
                              style={{ backgroundColor: primaryColor, color: previewTextOnPrimary }}
                            >
                              Agendar visita
                            </span>
                            <button
                              type="button"
                              onClick={() => jumpToTab("pro_tools", "agent-ai-config-section")}
                              className={`px-3 py-1.5 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
                                previewDarkText
                                  ? "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-100"
                                  : "border-white/25 bg-black/40 text-white hover:bg-white/20"
                              }`}
                            >
                              <Bot className="w-3.5 h-3.5" style={{ color: previewAccent }} />
                              Personalizar nombre y avatar de mi Agente IA ({aiAgentName.trim() || "Libre"}) →
                            </button>
                          </div>
                        </div>

                        <div
                          className={`rounded-xl p-3 border text-xs space-y-2 ${
                            isPreviewLight && !hasPreviewBanner
                              ? "bg-white border-zinc-200 text-zinc-900 shadow-sm"
                              : isPreviewCrystal || hasPreviewBanner
                                ? "bg-black/55 backdrop-blur-md border-white/20 text-white"
                                : "bg-zinc-900/90 border-white/15 text-white"
                          }`}
                        >
                          <div className="h-16 rounded-lg opacity-85" style={{ background: `linear-gradient(135deg, ${primaryColor}55, ${secondaryColor})` }} />
                          <p className="font-bold text-[11px] truncate">Apartamento en Venta · Muestra</p>
                          <div className="flex items-center justify-between text-[10px]">
                            <span className={isPreviewLight && !hasPreviewBanner ? "text-zinc-500" : "text-zinc-300"}>120 m² · 3 hab</span>
                            <span className="font-black" style={{ color: previewAccent }}>$850M</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Nombre de tu Agencia o Marca Personal *
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: Inversiones & Bienes Raíces Imperial"
                    value={agencyName}
                    onChange={(e) => setAgencyName(e.target.value)}
                    className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Identificador / Subdominio de tu Sitio Web
                  </label>
                  <div className="flex items-center bg-background border border-border rounded-xl overflow-hidden">
                    <span className="px-3 text-xs text-muted-foreground font-mono bg-secondary/40 py-3 border-r border-border">
                      https://
                    </span>
                    <input
                      type="text"
                      placeholder="mi-inmobiliaria"
                      value={subdomain}
                      onChange={(e) => setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
                      className="flex-1 bg-transparent px-3 py-3 text-sm text-foreground font-mono outline-none"
                    />
                    <span className="px-3 text-xs text-muted-foreground font-mono bg-secondary/40 py-3 border-l border-border">
                      .vecygroup.com
                    </span>
                  </div>
                  {subdomain && (
                    <p className="text-[11px] text-primary font-mono">
                      Disponible en https://{subdomain}.vecygroup.com y /s/{subdomain}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Plantilla Prediseñada de Brochure & Sitio
                  </label>
                  <select
                    value={templateStyle}
                    onChange={(e) => setTemplateStyle(normalizeTemplateStyle(e.target.value))}
                    className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    {VECY_TEMPLATE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-zinc-400">
                    También puedes elegir cualquiera de las 4 plantillas en las tarjetas visuales de arriba.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Color Primario de tu Marca
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-12 h-11 rounded-xl cursor-pointer bg-transparent border border-border"
                    />
                    <input
                      type="text"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="flex-1 bg-background border border-border rounded-xl px-4 py-3 text-sm font-mono text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Color Secundario / Fondos Oscuros
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={secondaryColor}
                      onChange={(e) => setSecondaryColor(e.target.value)}
                      className="w-12 h-11 rounded-xl cursor-pointer bg-transparent border border-border"
                    />
                    <input
                      type="text"
                      value={secondaryColor}
                      onChange={(e) => setSecondaryColor(e.target.value)}
                      className="flex-1 bg-background border border-border rounded-xl px-4 py-3 text-sm font-mono text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Logo o Foto de tu Marca / Perfil (PNG/JPG/WebP/SVG)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {customLogoUrl && (
                      <img
                        src={customLogoUrl}
                        alt={agencyName || "Logo de marca"}
                        className="w-11 h-11 rounded-xl object-contain bg-black border border-[#bf953f]/35 p-1 shrink-0"
                      />
                    )}
                    <input
                      type="url"
                      placeholder="https://.../logo-mi-agencia.png o sube una imagen"
                      value={customLogoUrl}
                      onChange={(e) => setCustomLogoUrl(e.target.value)}
                      className="flex-1 min-w-[160px] bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                    <label className="px-3.5 py-3 rounded-xl bg-[#d4af37] hover:bg-[#e5c258] text-black text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                      {uploadingBrandLogo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      <span>{uploadingBrandLogo ? "Subiendo..." : "Subir Imagen"}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="sr-only"
                        onChange={handleUploadBrandLogo}
                        disabled={uploadingBrandLogo}
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    WhatsApp Comercial (Saldrá en tus Fichas con Marca)
                  </label>
                  <input
                    type="text"
                    placeholder="+57 300 000 0000"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Correo Comercial (Saldrá en tus Fichas con Marca)
                  </label>
                  <input
                    type="email"
                    placeholder="gerencia@miagencia.com"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Eslogan / Subtítulo Corporativo
                  </label>
                  <input
                    type="text"
                    placeholder="Especialistas en Inversiones & Corretaje"
                    value={slogan}
                    onChange={(e) => setSlogan(e.target.value)}
                    className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>

                <div className="md:col-span-2 lg:col-span-3 space-y-2">
                  {(() => {
                    const c = evaluateBrandContrast(primaryColor, secondaryColor);
                    return (
                      <div className={`rounded-xl px-4 py-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${c.isReadable ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300" : "bg-amber-500/10 border-amber-500/30 text-amber-200"}`}>
                        <span>
                          <strong>Contraste de colores:</strong> {c.ratio}:1 ({c.level}) {c.warning ? `— ${c.warning}` : "— Lectura óptima en tu sitio web"}
                        </span>
                        {subdomain && (
                          <span className="font-mono text-[11px] text-zinc-200">
                            vecygroup.com/@{subdomain} · vecygroup.com/inmobiliaria/{subdomain}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Titular Principal del Sitio (Opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Encuentra tu próximo hogar con respaldo en Bogotá"
                      value={heroTitle}
                      onChange={(e) => setHeroTitle(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Foto de Portada del Sitio Web (Hero Banner)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {heroBannerUrl && (
                        <img
                          src={heroBannerUrl}
                          alt="Portada del sitio"
                          className="w-16 h-11 rounded-xl object-cover bg-black border border-[#bf953f]/35 shrink-0"
                        />
                      )}
                      <input
                        type="url"
                        placeholder="https://.../portada.jpg o sube una foto horizontal"
                        value={heroBannerUrl}
                        onChange={(e) => setHeroBannerUrl(e.target.value)}
                        className="flex-1 min-w-[160px] bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                      />
                      <label className="px-3.5 py-3 rounded-xl bg-[#d4af37] hover:bg-[#e5c258] text-black text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                        {uploadingHeroBanner ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                        <span>{uploadingHeroBanner ? "Subiendo..." : "Subir Portada"}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={handleUploadHeroBanner}
                          disabled={uploadingHeroBanner}
                        />
                      </label>
                      {heroBannerUrl && (
                        <button
                          type="button"
                          onClick={() => setHeroBannerUrl("")}
                          className="px-3 py-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-zinc-200 text-xs font-bold cursor-pointer shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {trustHighlights.length > 0 && (
                  <div className="md:col-span-2 lg:col-span-3 space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Pilares de Confianza (3 frases cortas bajo el titular)
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[0, 1, 2].map((idx) => (
                        <input
                          key={idx}
                          type="text"
                          placeholder={`Pilar ${idx + 1}`}
                          value={trustHighlights[idx] || ""}
                          onChange={(e) => {
                            const next = [...trustHighlights];
                            next[idx] = e.target.value;
                            setTrustHighlights(next);
                          }}
                          className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Biografía de tu marca o perfil
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Cuéntale a tus clientes tu experiencia, zonas de especialidad y servicios..."
                      value={biography}
                      onChange={(e) => setBiography(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary resize-none"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      TikTok / Enlace adicional (Opcional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://tiktok.com/@tumarca"
                      value={tiktokUrl}
                      onChange={(e) => setTiktokUrl(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                    <p className="text-[11px] text-zinc-400">
                      ¿Tienes dominio propio (Growth / Élite IA)? Apunta tu registro <strong>CNAME</strong> a <code className="text-primary">cname.vecygroup.com</code>.
                    </p>
                  </div>
                </div>

                <div className="md:col-span-2 lg:col-span-3">
                  <label className="flex items-center gap-3 p-4 rounded-xl bg-secondary/30 border border-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showNetworkCatalog}
                      onChange={(e) => setShowNetworkCatalog(e.target.checked)}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-foreground block">
                        Incluir catálogo colaborativo de la red en mi portal marca blanca
                      </span>
                      <span className="text-muted-foreground">
                        Si lo activas, tus visitantes podrán ver tus inmuebles exclusivos y también opciones aliadas 40/20/40 bajo tu marca. Si lo desactivas, se mostrará únicamente tu portafolio propio.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-border">
                {hasCustomWebsiteAccess ? (
                  <button
                    type="submit"
                    disabled={updateBrandMutation.isPending}
                    className="btn-gold px-8 py-3.5 text-xs font-black uppercase tracking-widest cursor-pointer"
                  >
                    {updateBrandMutation.isPending ? "Guardando..." : "Guardar Mi Marca & Actualizar Sitio Web"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={updateBrandMutation.isPending}
                      onClick={() => {
                        updateBrandMutation.mutate({
                          contactOnly: true,
                          phone: contactPhone,
                          email: contactEmail,
                          themeConfig: {
                            agencyName,
                            contactPhone,
                            contactEmail,
                          },
                        });
                      }}
                      className="px-5 py-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/15 text-zinc-200 text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      {updateBrandMutation.isPending ? "Guardando..." : "Guardar solo mis datos de contacto (Gratis)"}
                    </button>
                    <a
                      href="/planes"
                      className="btn-gold px-7 py-3.5 text-xs font-black uppercase tracking-widest text-center"
                    >
                      Activar Plan Pro para Guardar y Publicar Mi Marca
                    </a>
                  </>
                )}
              </div>
            </form>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 3: HERRAMIENTAS PRO PERSONALIZABLES (AGENDA PRO + AGENTE IA)   */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "pro_tools" && (
            <div className="space-y-8 animate-fade-in">
              <form onSubmit={handleSaveBrandAndTools} className="space-y-8">
                {/* HERRAMIENTA PRO 1: VECY AGENDA PRO MARCA PROPIA */}
              <div className="panel-card p-8 border border-primary/30 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-primary/15 border border-primary/40 flex items-center justify-center text-primary">
                      <CalendarCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-xl font-black text-foreground">1. Vecy Agenda Pro (Marca Propia)</h3>
                        <span className="badge-gold">Add-On Pro</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        El mismo motor antifraude con validación de identidad en Policía/Registraduría, firma electrónica y contrato de puntas en PDF, pero con tus colores, tu logo y enviando las notificaciones directamente a tu propio WhatsApp y Correo.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer bg-secondary px-4 py-2 rounded-xl border border-border">
                    <input
                      type="checkbox"
                      checked={agendaProEnabled}
                      onChange={(e) => setAgendaProEnabled(e.target.checked)}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-xs font-black uppercase tracking-wider text-foreground">
                      {agendaProEnabled ? "Activa en Mi Sitio" : "Inactiva"}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      WhatsApp Propio para Recibir Citas *
                    </label>
                    <input
                      type="text"
                      placeholder="+57 300 000 0000"
                      value={agendaNotifyWhatsapp}
                      onChange={(e) => setAgendaNotifyWhatsapp(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Recibirás al instante cada cita agendada y el estado de antecedentes del visitante.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Correo Propio para Recibir Contratos PDF *
                    </label>
                    <input
                      type="email"
                      placeholder="citas@tuinmobiliaria.com"
                      value={agendaNotifyEmail}
                      onChange={(e) => setAgendaNotifyEmail(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Recibirás copia automática del Contrato de Puntas Compartidas firmado digitalmente.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Título Personalizado de tu Agenda Pro
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Agenda Oficial Inmobiliaria Imperial"
                      value={agendaCustomHeader}
                      onChange={(e) => setAgendaCustomHeader(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                    {myBrand?.id && (
                      <a
                        href={`/agenda?agentId=${myBrand.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-bold pt-1"
                      >
                        Probar mi Vecy Agenda Pro personalizada →
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* HERRAMIENTA PRO 2: WIDGET DE AGENTE IA PERSONALIZABLE (NOMBRE 100 % LIBRE + VOCES + PERSONALIDADES + VISTA PREVIA) */}
              <div id="agent-ai-config-section" className="panel-card p-6 sm:p-8 border border-[#bf953f]/35 space-y-6">
                {!hasAiAgentAccess && (
                  <div className="rounded-2xl border border-[#d4af37]/45 bg-[#d4af37]/10 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#fcf6ba]">
                        <Sparkles className="w-3.5 h-3.5 text-[#d4af37]" />
                        Modo Experiencia en Vivo — Agente IA Propio
                      </span>
                      <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                        En tu <strong>Plan Profesional</strong> tu sitio web muestra tu <strong>Botón Flotante Directo a WhatsApp</strong> (tipo Wasi). Para encender tu propio <strong>Agente IA 24/7</strong> (con el nombre, avatar y saludo que elijas · 1.500 respuestas/mes) y tu dominio <strong>.com/.co</strong>, activa el <strong>Plan Inmobiliaria ($129.900/mes)</strong> — mientras tanto puedes probarlo en la Vista Previa interactiva.
                      </p>
                    </div>
                    <a
                      href="/planes"
                      className="btn-gold px-5 py-3 text-xs font-black uppercase tracking-widest shrink-0 text-center"
                    >
                      Mejorar Plan
                    </a>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[#d4af37]/15 border border-[#d4af37]/40 flex items-center justify-center text-[#d4af37]">
                      <Bot className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-xl font-black text-foreground">
                          2. Widget de Agente IA Personalizable (Nombre 100 % Libre)
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#d4af37]/15 text-[#fcf6ba] border border-[#bf953f]/35">
                          IA 24/7 en tu Sitio y Fichas con Marca
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Tú decides libremente cómo se llama tu asistente (ej. Valeria, Camilo, Aura, Asistente Norte). Los nombres sugeridos abajo son solo atajos opcionales.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer bg-secondary px-4 py-2 rounded-xl border border-border">
                    <input
                      type="checkbox"
                      checked={aiWidgetEnabled}
                      onChange={(e) => setAiWidgetEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#d4af37]"
                    />
                    <span className="text-xs font-black uppercase tracking-wider text-foreground">
                      {aiWidgetEnabled ? "Widget IA Activo" : "Inactivo"}
                    </span>
                  </label>
                </div>

                {/* Campo principal: Nombre 100 % Libre + Vista Previa del Chat */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                  <div className="space-y-3 rounded-2xl bg-[#0d0d10] border border-[#d4af37]/30 p-4">
                    <label className="text-xs font-black text-[#fcf6ba] uppercase tracking-wider block">
                      Ponle el nombre que tú quieras a tu Agente IA (100 % libre)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Valeria, Camilo, Aura, Asistente Norte..."
                      value={aiAgentName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAiAgentName(val);
                        setCustomAiIdentityMode(resolveAgentAiPresetId(val) === "otro");
                      }}
                      className="w-full bg-[#09090b] border border-[#d4af37]/40 rounded-xl px-4 py-3 text-sm text-white font-semibold outline-none focus:border-[#d4af37]"
                    />
                    <p className="text-[11px] text-zinc-400">
                      Escribe cualquier nombre propio o comercial (ej. Valeria, Camilo, Aura, Asistente Norte). Los nombres sugeridos abajo son solo atajos opcionales.
                    </p>
                  </div>

                  {/* Vista Previa en Vivo del Chat del Agente IA */}
                  <div className="rounded-2xl border border-white/15 bg-[#09090b] overflow-hidden">
                    <div
                      className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-white/10"
                      style={{ backgroundColor: secondaryColor }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {aiAvatarUrl ? (
                          <img src={aiAvatarUrl} alt={aiAgentName || "Agente IA"} className="w-8 h-8 rounded-full object-cover border border-white/30 shrink-0" />
                        ) : (
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center font-black text-xs shrink-0"
                            style={{ backgroundColor: primaryColor, color: pickReadableTextColor(primaryColor) }}
                          >
                            {(aiAgentName.trim() || "IA").slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-black text-white truncate">
                            {aiAgentName.trim() || "Tu Agente IA"} · <span className="uppercase text-[9px] opacity-80">{aiPersonality}</span>
                          </p>
                          <p className="text-[10px] text-zinc-300 truncate">{agencyName.trim() || myBrand?.name || "Tu Inmobiliaria"}</p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/20 text-emerald-300 shrink-0">
                        Vista Previa
                      </span>
                    </div>
                    <div className="p-3.5 bg-[#0d0d10]">
                      <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-xs text-zinc-200 leading-relaxed">
                        {aiWelcomeMessage.trim() ||
                          `¡Hola! Soy ${aiAgentName.trim() || "tu asistente IA"}, ${aiGender === "male" ? "tu asesor" : "tu asesora"} de inteligencia artificial en ${agencyName.trim() || myBrand?.name || "tu inmobiliaria"}. ¿En qué te ayudo hoy?`}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Selector de 6 identidades de Agente IA (Atajos opcionales) */}
                {(() => {
                  const resolvedPreset: AgentAiPresetId = customAiIdentityMode
                    ? "otro"
                    : resolveAgentAiPresetId(aiAgentName);
                  return (
                    <div className="space-y-2.5">
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                        Atajos opcionales (o usa tu nombre libre arriba)
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        {AGENT_AI_PRESETS.map((preset) => {
                          const isSelected = resolvedPreset === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setCustomAiIdentityMode(false);
                                setAiAgentName(preset.name);
                                setAiGender(preset.gender);
                                setAiPersonality(preset.defaultPersonality);
                              }}
                              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                                isSelected
                                  ? "bg-[#d4af37]/20 border-[#d4af37] text-white shadow-[0_0_20px_rgba(212,175,55,0.2)]"
                                  : "bg-[#0a0a0a] border-white/10 text-zinc-300 hover:border-[#bf953f]/50"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-black uppercase text-[#d4af37]">
                                  {preset.name}
                                </span>
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/5 text-zinc-300">
                                  {preset.genderLabel}
                                </span>
                              </div>
                              <span className="text-[10px] font-semibold text-zinc-300 block mt-1">
                                {preset.voiceLabel}
                              </span>
                              <span className="text-[9px] text-zinc-400 leading-tight block mt-0.5">
                                {preset.desc}
                              </span>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setCustomAiIdentityMode(true)}
                          className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                            resolvedPreset === "otro"
                              ? "bg-[#d4af37]/20 border-[#d4af37] text-white shadow-[0_0_20px_rgba(212,175,55,0.2)]"
                              : "bg-[#0a0a0a] border-white/10 text-zinc-300 hover:border-[#bf953f]/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-black uppercase text-[#d4af37]">
                              Otro
                            </span>
                            <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/5 text-zinc-300">
                              M / F
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-zinc-300 block mt-1">
                            Nombre y Género Libre
                          </span>
                          <span className="text-[9px] text-zinc-400 leading-tight block mt-0.5">
                            Libertad total para elegir el nombre y género que quieras
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Selección Femenina / Masculina */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Género de tu Agente IA
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setAiGender("female");
                          if (!aiAgentName.trim()) setAiAgentName("Sofía");
                        }}
                        className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider border transition-all cursor-pointer ${
                          aiGender === "female"
                            ? "bg-[#d4af37]/20 border-[#d4af37] text-[#fcf6ba]"
                            : "bg-background border-border text-muted-foreground"
                        }`}
                      >
                        👩 IA Femenina
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAiGender("male");
                          if (!aiAgentName.trim()) setAiAgentName("Juan Pablo");
                        }}
                        className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider border transition-all cursor-pointer ${
                          aiGender === "male"
                            ? "bg-[#d4af37]/20 border-[#d4af37] text-[#fcf6ba]"
                            : "bg-background border-border text-muted-foreground"
                        }`}
                      >
                        👨 IA Masculino
                      </button>
                    </div>
                  </div>

                  {/* Nombre del Agente IA */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Nombre de tu Agente IA
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Sofía, Natalia, Juan Pablo, Daniel, María o el nombre que prefieras"
                      value={aiAgentName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAiAgentName(val);
                        setCustomAiIdentityMode(resolveAgentAiPresetId(val) === "otro");
                      }}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>

                  {/* Saludo de bienvenida */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Saludo Inicial en el Widget
                    </label>
                    <input
                      type="text"
                      placeholder="¡Hola! ¿Te ayudo a encontrar inmueble o agendar visita?"
                      value={aiWelcomeMessage}
                      onChange={(e) => setAiWelcomeMessage(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>

                {/* Botones Rápidos de Personalidad */}
                <div className="space-y-3">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Personalidad Predefinida (Selecciona 1 con un clic)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {PERSONALITY_OPTIONS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setAiPersonality(p.id)}
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          aiPersonality === p.id
                            ? "bg-primary/20 border-primary text-foreground shadow-lg"
                            : "bg-background border-border text-muted-foreground hover:border-white/20"
                        }`}
                      >
                        <span className="text-xs font-black uppercase block text-primary">{p.label}</span>
                        <span className="text-[10px] leading-tight block mt-1">{p.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                  {/* Prompt Personalizado Libre */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    Inyectar Prompt Propio / Reglas Especiales de tu Inmobiliaria (Opcional)
                  </label>
                  <textarea
                    placeholder="Ej: Somos especialistas en el norte de Bogotá y Sabana. Nuestro horario de atención presencial es de Lunes a Sábado de 8am a 6pm. Siempre ofrece primero agendar cita en nuestra Agenda Pro..."
                    value={aiCustomPrompt}
                    onChange={(e) => setAiCustomPrompt(e.target.value)}
                    className="w-full h-28 bg-background border border-border rounded-xl p-4 text-sm text-foreground outline-none focus:border-primary resize-none"
                  />
                </div>

                {/* Avatar circular (PNG gratis o IA por cuota) + WhatsApp respaldo humano */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      Avatar de tu Agente IA (PNG circular gratis o IA por cuota)
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      {aiAvatarUrl ? (
                        <img src={aiAvatarUrl} alt={aiAgentName || "Avatar IA"} className="w-12 h-12 rounded-full object-cover border border-primary/50 bg-black" />
                      ) : (
                        <div className="w-12 h-12 rounded-full border border-dashed border-zinc-600 flex items-center justify-center text-zinc-400">
                          <Bot className="w-5 h-5" />
                        </div>
                      )}
                      <label className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-white cursor-pointer">
                        {uploadingAiAvatar ? "Recortando..." : "Subir PNG propio"}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          disabled={uploadingAiAvatar}
                          onChange={async (ev) => {
                            const f = ev.target.files?.[0];
                            ev.target.value = "";
                            if (!f) return;
                            setUploadingAiAvatar(true);
                            try {
                              const circularPng = await cropCircularPngAvatar(f, 512);
                              const fd = new FormData();
                              fd.append("purpose", "agent_avatar");
                              fd.append("file", circularPng);
                              const resp = await fetch("/api/janIA/upload?purpose=agent_avatar", { method: "POST", body: fd });
                              const json = await resp.json();
                              if (json?.fileUrl) {
                                setAiAvatarUrl(json.fileUrl);
                                toast.success("Avatar circular PNG listo. Guarda tu configuración para aplicarlo.");
                              } else {
                                toast.error("No se pudo subir el avatar.");
                              }
                            } catch {
                              toast.error("Error procesando la imagen PNG.");
                            } finally {
                              setUploadingAiAvatar(false);
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={generateAiAvatarMutation.isPending}
                        onClick={async () => {
                          try {
                            const res = await generateAiAvatarMutation.mutateAsync({
                              agentName: aiAgentName || "Sofía IA",
                              gender: aiGender,
                            });
                            setAiAvatarUrl(res.avatarUrl);
                            toast.success(`Avatar IA creado (${res.aiAvatarsUsed}/${res.aiAvatarsLimit} este mes).`);
                          } catch (err: any) {
                            toast.error(err?.message || "No se pudo generar el avatar con IA.");
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-primary text-black text-[11px] font-black uppercase tracking-wider cursor-pointer"
                      >
                        {generateAiAvatarMutation.isPending ? "Generando..." : "Generar con IA"}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                      WhatsApp de respaldo (derivación a humano)
                    </label>
                    <input
                      type="tel"
                      placeholder="+57 300 000 0000"
                      value={aiWhatsappFallback}
                      onChange={(e) => setAiWhatsappFallback(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>
              </div>

              {/* HERRAMIENTA PRO 3: SIMULADOR HIPOTECARIO & RENTABILIDAD ROI */}
              <div className="panel-card p-6 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                    <Calculator className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-base font-black text-foreground">
                      3. Simulador Hipotecario Bancario & Calculadora ROI Inversor (Marca Propia)
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Se inserta automáticamente en tus fichas de inmuebles con los colores de tu agencia para calcular cuota mensual y renta estimada.
                    </p>
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer bg-secondary px-4 py-2 rounded-xl border border-border">
                  <input
                    type="checkbox"
                    checked={roiCalculatorEnabled}
                    onChange={(e) => setRoiCalculatorEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span className="text-xs font-black uppercase">Activo</span>
                </label>
              </div>

              {/* HERRAMIENTAS PRO 4, 5, 6 Y 7: SUITE PROPTECH IA VECY */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="panel-card p-5 border border-amber-500/30 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                      <Search className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-foreground">
                        4. Buscador Inteligente JanIA & Curador de Colecciones
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Búsqueda en lenguaje natural con porcentaje de afinidad (85%-99%) y colecciones curadas para compartir por WhatsApp.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer bg-secondary px-3 py-1.5 rounded-xl border border-border shrink-0">
                    <input
                      type="checkbox"
                      checked={janiaSearchEnabled}
                      onChange={(e) => setJaniaSearchEnabled(e.target.checked)}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-[11px] font-black uppercase">Activo</span>
                  </label>
                </div>

                <div className="panel-card p-5 border border-[#d4af37]/30 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#d4af37]/15 border border-[#d4af37]/40 flex items-center justify-center text-[#f5d77f] shrink-0">
                      <TrendingUp className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-foreground">
                        5. Avalúo Instantáneo ACM & Captador de Propietarios
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Calcula valor comercial, precio/m² y canon mensual en tu sitio web y te envía el propietario interesado (+50 vPoints).
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer bg-secondary px-3 py-1.5 rounded-xl border border-border shrink-0">
                    <input
                      type="checkbox"
                      checked={instantValuatorEnabled}
                      onChange={(e) => setInstantValuatorEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#d4af37]"
                    />
                    <span className="text-[11px] font-black uppercase">Activo</span>
                  </label>
                </div>

                <div className="panel-card p-5 border border-pink-500/30 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-pink-500/15 border border-pink-500/40 flex items-center justify-center text-pink-400">
                      <Wand2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-foreground">
                        6. Estudio de Home Staging Virtual & Remodelación IA
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Visor interactivo Antes/Después con 5 estilos de interiorismo arquitectónico y proyección de valorización (+14% a +18%).
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer bg-secondary px-3 py-1.5 rounded-xl border border-border shrink-0">
                    <input
                      type="checkbox"
                      checked={virtualStagingEnabled}
                      onChange={(e) => setVirtualStagingEnabled(e.target.checked)}
                      className="w-4 h-4 accent-pink-500"
                    />
                    <span className="text-[11px] font-black uppercase">Activo</span>
                  </label>
                </div>

                <div className="panel-card p-5 border border-cyan-500/30 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                      <FileSignature className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-foreground">
                        7. Generador de Contratos & Promesas Ley 527
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Expide contratos de arriendo Ley 820, promesas de compraventa y mandatos con tu logo, código CUV y sello SHA-256.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer bg-secondary px-3 py-1.5 rounded-xl border border-border shrink-0">
                    <input
                      type="checkbox"
                      checked={contractGeneratorEnabled}
                      onChange={(e) => setContractGeneratorEnabled(e.target.checked)}
                      className="w-4 h-4 accent-cyan-500"
                    />
                    <span className="text-[11px] font-black uppercase">Activo</span>
                  </label>
                </div>
              </div>

                <div className="flex flex-wrap justify-end gap-3">
                  {hasAiAgentAccess ? (
                    <button
                      type="submit"
                      disabled={updateBrandMutation.isPending}
                      className="btn-gold px-8 py-3.5 text-xs font-black uppercase tracking-widest cursor-pointer"
                    >
                      {updateBrandMutation.isPending ? "Guardando Herramientas..." : "Guardar y Activar Mis 7 Herramientas Pro"}
                    </button>
                  ) : (
                    <a
                      href="/planes"
                      className="btn-gold px-8 py-3.5 text-xs font-black uppercase tracking-widest text-center"
                    >
                      Activar Plan Pro para Publicar Mi Agente IA 24/7
                    </a>
                  )}
                </div>
              </form>

              {/* PANEL AGENTE JANIA PRIVADO (RAG + WHATSAPP CLOUD BYO-NUMBER) */}
              <PrivateJaniaChannelPanel />

              {/* CONSOLA EN VIVO PARA USAR LAS HERRAMIENTAS PROPTECH EN EL DASHBOARD */}
              <div className="pt-4">
                <AgentProptechSuite
                  agentUserId={myBrand?.id}
                  agencyName={agencyName || myBrand?.name || "Mi Agencia"}
                  customLogoUrl={customLogoUrl}
                  primaryColor={primaryColor}
                  secondaryColor={secondaryColor}
                  contactPhone={contactPhone || "+57 316 656 9719"}
                  isDashboardPreview={true}
                />
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 4: FÁBRICA DE ENLACES CON SENSOR (MARCA PROPIA Y MARCA BLANCA) */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "links" && (
            <div className="animate-fade-in">
              <div className="panel-card p-8">
                <div className="flex items-center gap-3 mb-2">
                  <Zap className="w-5 h-5 text-primary" />
                  <h2 className="text-xl font-bold text-foreground">
                    Fábrica de Enlaces con Sensor de Seguimiento (Con Marca y Marca Blanca Neutra)
                  </h2>
                </div>
                <p className="text-muted-foreground text-sm mb-8">
                  Cada enlace lleva instalado nuestro sensor inteligente de atribución. Tanto si lo compartes con tu marca como si lo publicas en Marca Blanca sin datos en redes sociales, el sistema detecta las visitas, descargas de PDF y te suma puntos (`vPoints`) para tu participación en las comisiones.
                </p>

                {loadingLinks ? (
                  <Skeleton className="h-40 w-full bg-secondary" />
                ) : stealthLinks?.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Zap className="w-10 h-10 mx-auto mb-3 opacity-30" />
                    <p>No tienes enlaces generados aún. Ve a "Mis Inmuebles" y pulsa "Crear Link Sensor".</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {stealthLinks?.map(({ link, property }) => {
                      const brandedFichaLink = `/ficha/${property.id}?mode=branded${myBrand?.id ? `&agentId=${myBrand.id}` : ""}&ref=${link.token}`;
                      const neutralFichaLink = `/ficha/${property.id}?mode=neutral&ref=${link.token}`;
                      const stealthFirewallLink = `/p/${link.token}`;

                      return (
                        <div
                          key={link.id}
                          className="p-5 rounded-2xl bg-secondary/50 border border-border hover:border-primary/30 transition-all space-y-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <div>
                              <p className="font-bold text-base text-primary">{property.name}</p>
                              <p className="text-xs font-mono text-muted-foreground mt-0.5">
                                Token Sensor: <span className="text-foreground">{link.token}</span> • {property.zone || property.location}
                              </p>
                            </div>
                            <div className="flex items-center gap-4">
                              <div className="text-center px-4 py-1.5 rounded-xl bg-background border border-border">
                                <p className="text-xl font-black text-primary">{link.clicks}</p>
                                <p className="text-[10px] uppercase font-bold text-muted-foreground">Clics Reales</p>
                              </div>
                            </div>
                          </div>

                          {/* 3 Opciones de Enlace con el mismo Sensor de Puntos */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-white/5">
                            <button
                              type="button"
                              onClick={() => handleCopyUrl(brandedFichaLink, `${link.token}_brand`, "Link Ficha Con Tu Marca")}
                              className="p-3 rounded-xl bg-[#0a0a0a] hover:bg-[#151515] border border-[#bf953f]/40 text-left flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div>
                                <span className="text-xs font-black text-[#d4af37] uppercase block">1. Ficha Con Mi Marca</span>
                                <span className="text-[10px] text-zinc-400">Con tu logo, colores, datos y sensor</span>
                              </div>
                              {copiedToken === `${link.token}_brand` ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-[#d4af37]" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyUrl(neutralFichaLink, `${link.token}_neutral`, "Link Ficha Marca Blanca Neutra")}
                              className="p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/15 text-left flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div>
                                <span className="text-xs font-black text-white uppercase block">2. Ficha Marca Blanca (Terceros)</span>
                                <span className="text-[10px] text-zinc-400">Sin contactos ni colores + Sensor activo</span>
                              </div>
                              {copiedToken === `${link.token}_neutral` ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-zinc-300" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyUrl(stealthFirewallLink, `${link.token}_stealth`, "Link Muro de Fuego")}
                              className="p-3 rounded-xl bg-amber-950/30 hover:bg-amber-900/40 border border-amber-500/30 text-left flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div>
                                <span className="text-xs font-black text-amber-300 uppercase block">3. Muro de Fuego Confidencial</span>
                                <span className="text-[10px] text-zinc-400">Exige registro de cédula para ver ficha</span>
                              </div>
                              {copiedToken === `${link.token}_stealth` ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-amber-400" />}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 5: MÉTRICAS DE MARKETING, SEO Y PUNTOS EN REDES SOCIALES       */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "analytics" && (
            <div className="space-y-6 animate-fade-in">
              <div className="panel-card p-8">
                <div className="flex items-center gap-3 mb-2">
                  <TrendingUp className="w-6 h-6 text-primary" />
                  <h2 className="text-xl font-black text-foreground">
                    Estadísticas de Crecimiento Publicitario, SEO y Puntos por Red Social
                  </h2>
                </div>
                <p className="text-sm text-muted-foreground mb-6">
                  Monitorea el tráfico real capturado por los sensores instalados en tus fichas con marca y en tus enlaces de marca blanca neutra.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
                  <div className="p-4 rounded-2xl bg-secondary/60 border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">WhatsApp</span>
                    <span className="text-2xl font-black text-emerald-400">{affiliateStats?.byPlatform?.whatsapp ?? 0}</span>
                  </div>
                  <div className="p-4 rounded-2xl bg-secondary/60 border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">Facebook / Instagram</span>
                    <span className="text-2xl font-black text-sky-400">
                      {(affiliateStats?.byPlatform?.facebook ?? 0) + (affiliateStats?.byPlatform?.instagram ?? 0)}
                    </span>
                  </div>
                  <div className="p-4 rounded-2xl bg-secondary/60 border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">Google SEO / Orgánico</span>
                    <span className="text-2xl font-black text-amber-400">{affiliateStats?.byPlatform?.google_seo ?? 0}</span>
                  </div>
                  <div className="p-4 rounded-2xl bg-secondary/60 border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">Escaneos QR en PDF</span>
                    <span className="text-2xl font-black text-purple-400">{affiliateStats?.qrScans ?? 0}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-5 rounded-2xl bg-primary/10 border border-primary/30">
                    <span className="text-xs font-bold uppercase text-primary block">Interacciones en Fichas Con Marca</span>
                    <span className="text-3xl font-black text-foreground mt-1 block">{affiliateStats?.brandedInteractions ?? 0}</span>
                    <span className="text-[11px] text-muted-foreground">Posicionando tu propia marca inmobiliaria</span>
                  </div>

                  <div className="p-5 rounded-2xl bg-zinc-900 border border-white/15">
                    <span className="text-xs font-bold uppercase text-zinc-300 block">Interacciones en Marca Blanca Neutra</span>
                    <span className="text-3xl font-black text-white mt-1 block">{affiliateStats?.neutralInteractions ?? 0}</span>
                    <span className="text-[11px] text-zinc-400">Compartidos sin datos de contacto pero acreditados a ti</span>
                  </div>

                  <div className="p-5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30">
                    <span className="text-xs font-bold uppercase text-emerald-300 block">Total Puntos Acumulados (vPoints)</span>
                    <span className="text-3xl font-black text-emerald-400 mt-1 block">{affiliateStats?.vPoints ?? 0} pts</span>
                    <span className="text-[11px] text-emerald-200/70">Participación activa en distribución colaborativa</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 6: CAPTAR INMUEBLE DE LA RED                                   */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "claim" && (
            <div className="animate-fade-in">
              <div className="panel-card p-8 mb-6">
                <div className="flex items-center gap-2 mb-2">
                  <Shield className="w-5 h-5 text-primary" />
                  <h2 className="text-xl font-bold text-foreground">Captar Inmueble de la Red Colaborativa</h2>
                </div>
                <p className="text-muted-foreground text-sm">
                  Los inmuebles mostrados aquí están disponibles para gestión comercial. Al vincularlos, puedes generar fichas con tu marca o enlaces de marca blanca neutra.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {loadingAvailable ? (
                  Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl bg-card" />)
                ) : availableProperties?.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-muted-foreground panel-card">
                    <p>No hay inmuebles pendientes de asignación en este instante.</p>
                  </div>
                ) : (
                  availableProperties?.map(prop => (
                    <div key={prop.id} className="panel-card p-6 border-dashed flex flex-col justify-between">
                      <div>
                        <h3 className="text-base font-semibold text-foreground mb-1">{prop.name}</h3>
                        <p className="text-xs text-muted-foreground mb-2">{prop.addressNeighborhood || prop.zone}</p>
                        <p className="text-lg font-bold text-primary mb-5">
                          ${Number(prop.price).toLocaleString("es-CO")} COP
                        </p>
                      </div>
                      <div className="space-y-2">
                        <button
                          onClick={() => claimMutation.mutate({ propertyId: prop.id })}
                          disabled={claimMutation.isPending}
                          className="btn-gold-outline w-full text-xs cursor-pointer"
                        >
                          <Plus className="w-4 h-4 mr-2" />
                          Vincular a Mi Portafolio
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════ */}
          {/* TAB 7: PUBLICAR INMUEBLE (ESTUDIO COMPLETO IA + ASISTENTE RÁPIDO)  */}
          {/* ══════════════════════════════════════════════════════════════════ */}
          {activeTab === "publish" && (
            <div className="animate-fade-in space-y-8">
              <div className="panel-card p-6 bg-gradient-to-r from-amber-500/15 via-primary/10 to-transparent border border-primary/40 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-foreground">
                    ¿Quieres subir galería fotográfica completa, amenidades internas/externas y subtipo exacto?
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Usa el Estudio Maestro de Publicación Unificada de Vecy Bienes Raíces para que la ficha técnica PDF quede perfecta al 100%.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProperty(null);
                    setIsUnifiedModalOpen(true);
                  }}
                  className="btn-gold px-6 py-3 text-xs font-black uppercase tracking-widest cursor-pointer"
                >
                  Abrir Estudio Maestro con Fotos + IA
                </button>
              </div>

              {/* ASISTENTE MAGICO */}
              <div className="panel-card p-8 border border-primary/20 relative overflow-hidden bg-gradient-to-br from-primary/5 to-transparent">
                <div className="flex items-center gap-3 mb-4">
                  <Sparkles className="w-6 h-6 text-primary animate-pulse" />
                  <h2 className="text-xl font-bold text-foreground">Asistente Rápido de JanIA (Texto o Link)</h2>
                </div>
                <p className="text-muted-foreground text-sm mb-6 leading-relaxed">
                  ¿Tienes una descripción de WhatsApp o el enlace de otra inmobiliaria? Pégalo aquí abajo y deja que JanIA rellene el formulario por ti.
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Pegar Mensaje de WhatsApp</label>
                    <textarea
                      placeholder="Ej: Apto en venta Cedritos. 3 habitaciones, 2 baños, 85 mts. Valor: 450 millones..."
                      value={publishText}
                      onChange={(e) => setPublishText(e.target.value)}
                      className="w-full h-32 bg-background border border-border rounded-xl p-4 text-sm text-foreground outline-none resize-none"
                    />
                    <button
                      type="button"
                      disabled={parseTextMutation.isPending || !publishText.trim()}
                      onClick={() => parseTextMutation.mutate({ text: publishText })}
                      className="btn-gold w-full text-xs cursor-pointer"
                    >
                      {parseTextMutation.isPending ? "JanIA está leyendo..." : "Autocompletar con JanIA (Texto)"}
                    </button>
                  </div>

                  <div className="space-y-3">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Pegar Enlace de Portal Inmobiliario</label>
                    <div className="flex flex-col h-full justify-between gap-3">
                      <div className="space-y-3">
                        <input
                          type="url"
                          placeholder="https://..."
                          value={publishUrl}
                          onChange={(e) => setPublishUrl(e.target.value)}
                          className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                        />
                        <p className="text-[11px] text-muted-foreground/60 leading-normal">
                          JanIA escaneará las características, título, precio y áreas para agilizar el registro.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={scrapeUrlMutation.isPending || !publishUrl.trim()}
                        onClick={() => scrapeUrlMutation.mutate({ url: publishUrl })}
                        className="btn-gold-outline w-full text-xs cursor-pointer"
                      >
                        {scrapeUrlMutation.isPending ? "Analizando enlace..." : "Autocompletar desde Enlace"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* FORMULARIO ESTRUCTURADO RÁPIDO */}
              <form onSubmit={handlePublishSubmit} className="panel-card p-8 space-y-6">
                <div className="flex items-center gap-2 pb-4 border-b border-border">
                  <FileText className="w-5 h-5 text-primary" />
                  <h3 className="text-lg font-bold text-foreground">Detalles Estructurados del Inmueble</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  <div className="space-y-2 col-span-full md:col-span-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Título del Anuncio *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Hermoso Apartamento Dúplex con Balcón en Cedritos"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Precio (COP) *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: 450000000"
                      value={formPrice}
                      onChange={(e) => setFormPrice(e.target.value.replace(/\D/g, ""))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground font-mono outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Tipo de Transacción</label>
                    <select
                      value={formTransactionType}
                      onChange={(e) => setFormTransactionType(e.target.value as any)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    >
                      <option value="venta">Venta</option>
                      <option value="arriendo">Arriendo</option>
                      <option value="arriendo_temporal">Arriendo Temporal</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Tipo de Inmueble</label>
                    <select
                      value={formPropertyType}
                      onChange={(e) => setFormPropertyType(e.target.value as any)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    >
                      <option value="apartment">Apartamento</option>
                      <option value="house">Casa</option>
                      <option value="building">Edificio</option>
                      <option value="warehouse">Bodega</option>
                      <option value="farm">Finca</option>
                      <option value="hotel">Hotel</option>
                      <option value="office">Oficina</option>
                      <option value="land">Lote / Terreno</option>
                      <option value="commercial">Local Comercial</option>
                      <option value="loft">Loft</option>
                      <option value="consultorio">Consultorio</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Ciudad</label>
                    <input
                      type="text"
                      placeholder="Bogotá"
                      value={formCity}
                      onChange={(e) => setFormCity(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Zona / Localidad *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Usaquén"
                      value={formZone}
                      onChange={(e) => setFormZone(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Barrio</label>
                    <input
                      type="text"
                      placeholder="Ej: Cedritos"
                      value={formNeighborhood}
                      onChange={(e) => setFormNeighborhood(e.target.value)}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Habitaciones</label>
                    <input
                      type="number"
                      min={0}
                      value={formBedrooms}
                      onChange={(e) => setFormBedrooms(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Baños</label>
                    <input
                      type="number"
                      min={0}
                      value={formBathrooms}
                      onChange={(e) => setFormBathrooms(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Garajes</label>
                    <input
                      type="number"
                      min={0}
                      value={formGarages}
                      onChange={(e) => setFormGarages(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Estrato</label>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={formStratum}
                      onChange={(e) => setFormStratum(Number(e.target.value))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Área Total (m²)</label>
                    <input
                      type="text"
                      placeholder="Ej: 85"
                      value={formAreaTotal}
                      onChange={(e) => setFormAreaTotal(e.target.value.replace(/\D/g, ""))}
                      className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-3 pt-6">
                    <input
                      type="checkbox"
                      id="isAmoblado"
                      checked={formIsAmoblado}
                      onChange={(e) => setFormIsAmoblado(e.target.checked)}
                      className="w-5 h-5 rounded bg-background border-border text-primary"
                    />
                    <label htmlFor="isAmoblado" className="text-sm font-semibold text-foreground select-none cursor-pointer">¿Está Amoblado?</label>
                  </div>

                  <div className="space-y-2 col-span-full">
                    <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">Descripción Detallada</label>
                    <textarea
                      placeholder="Comentarios adicionales sobre el inmueble..."
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                      className="w-full h-32 bg-background border border-border rounded-xl p-4 text-sm text-foreground outline-none resize-none"
                    />
                  </div>
                </div>

                <div className="pt-6 border-t border-border flex justify-end">
                  <button
                    type="submit"
                    disabled={createPropertyMutation.isPending}
                    className="btn-gold px-8 py-3 text-sm cursor-pointer"
                  >
                    {createPropertyMutation.isPending ? "Publicando..." : "Publicar Inmueble en Vecy Bienes Raíces"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {activeTab === "crm" && (
            <CrmKanbanBoard onOpenEmailPanel={() => setActiveTab("email_automation")} />
          )}

          {activeTab === "email_automation" && (
            <EmailAutomationPanel />
          )}

          {activeTab === "legal_suite" && (
            <AgentCtlStudyTool />
          )}

          {activeTab === "alerts" && (
            <WhatsappAlertsPanel />
          )}

          {activeTab === "billing" && (
            <section className="panel-card p-6 sm:p-8 space-y-6 animate-fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    Área privada de facturación
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white mt-1">
                    Mi Plan y Pagos
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                    Solo tú puedes ver este resumen y el historial de tus transacciones.
                  </p>
                </div>
                <a
                  href="/planes"
                  className="btn-gold w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 text-xs font-black uppercase tracking-wider cursor-pointer"
                >
                  Cambiar o mejorar mi plan
                </a>
              </div>

              {mySubSummary?.entitlements && (
                <div className="rounded-2xl bg-black/40 border border-[#d4af37]/30 p-5 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-widest text-primary">
                    Plan activo
                  </div>
                  <div className="text-lg sm:text-xl font-black text-white">
                    {mySubSummary.entitlements.plan.name}
                  </div>
                  <p className="text-xs text-zinc-300">
                    Inmuebles activos:{" "}
                    <strong className="text-white">{mySubSummary.entitlements.usage.activeProperties}</strong> /{" "}
                    {mySubSummary.entitlements.plan.maxActiveProperties < 0
                      ? "Ilimitados"
                      : mySubSummary.entitlements.plan.maxActiveProperties}{" "}
                    · Requerimientos:{" "}
                    <strong className="text-white">{mySubSummary.entitlements.usage.activeRequirements}</strong> /{" "}
                    {mySubSummary.entitlements.plan.maxActiveRequirements < 0
                      ? "Ilimitados"
                      : mySubSummary.entitlements.plan.maxActiveRequirements}
                  </p>
                </div>
              )}

              <div>
                <h3 className="text-base font-black uppercase tracking-tight text-white mb-3">
                  Historial reciente de pagos
                </h3>
                {Array.isArray(mySubSummary?.recentTransactions) && mySubSummary.recentTransactions.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-left text-xs border-collapse min-w-[540px]">
                      <thead>
                        <tr className="border-b border-zinc-800 bg-black/40 text-zinc-400 uppercase tracking-wider">
                          <th className="py-2.5 px-3">Referencia</th>
                          <th className="py-2.5 px-3">Plan / Concepto</th>
                          <th className="py-2.5 px-3">Valor</th>
                          <th className="py-2.5 px-3">Estado</th>
                          <th className="py-2.5 px-3">Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mySubSummary.recentTransactions.map((tx: any) => {
                          const st = String(tx.status || "PENDING").toUpperCase();
                          const statusLabel =
                            st === "APPROVED"
                              ? "Aprobado"
                              : st === "PENDING"
                                ? "Pendiente"
                                : "Rechazado";
                          const statusClass =
                            st === "APPROVED"
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                              : st === "PENDING"
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                                : "bg-red-500/20 text-red-300 border-red-500/30";
                          const amountCop = new Intl.NumberFormat("es-CO", {
                            style: "currency",
                            currency: "COP",
                            maximumFractionDigits: 0,
                          }).format(Math.round(Number(tx.amountInCents || 0) / 100));
                          return (
                            <tr key={tx.id} className="border-b border-zinc-900 text-zinc-200">
                              <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-400">{tx.reference}</td>
                              <td className="py-2.5 px-3 font-semibold uppercase">{tx.planCode}</td>
                              <td className="py-2.5 px-3 font-bold text-primary">{amountCop}</td>
                              <td className="py-2.5 px-3">
                                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${statusClass}`}>
                                  {statusLabel}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-zinc-400">
                                {tx.createdAt ? new Date(tx.createdAt).toLocaleDateString("es-CO") : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-400 rounded-xl border border-white/10 bg-black/30 p-4">
                    Aún no tienes pagos registrados en tu cuenta.
                  </p>
                )}
              </div>
            </section>
          )}

        </div>
      </main>

      {/* Modal Unificado de Publicación (19 tipos + fotos + fichas) */}
      <UnifiedPublishModal
        isOpen={isUnifiedModalOpen}
        onClose={() => {
          setIsUnifiedModalOpen(false);
          setEditingProperty(null);
        }}
        defaultTab="oferta"
        editProperty={editingProperty}
        onSuccess={() => {
          refetchProps();
          refetchAvailable();
          setIsUnifiedModalOpen(false);
          setEditingProperty(null);
        }}
      />
      <Footer />
    </div>
  );
}
