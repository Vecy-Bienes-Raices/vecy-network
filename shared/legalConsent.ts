export const LEY_1581_CONSENT_VERSION = "LEY1581-527-2026-v1";

export const LEY_1581_CONSENT_SUMMARY =
  "Autorizo de manera previa, expresa e informada el tratamiento de mis datos personales y la consulta en fuentes públicas oficiales (ADRES, Policía, Procuraduría y Contraloría) únicamente para validar mi identidad y gestionar mi cita inmobiliaria, conforme a la Ley 1581 de 2012 y con trazabilidad electrónica según la Ley 527 de 1999.";

export const OFFICIAL_VERIFICATION_LINKS = {
  adres: {
    label: "ADRES (BDUA)",
    url: "https://www.adres.gov.co/consulte-su-eps",
  },
  policia: {
    label: "Policía Nacional",
    url: "https://antecedentes.policia.gov.co:7005/WebJudicial/",
  },
  procuraduria: {
    label: "Procuraduría",
    url: "https://www.procuraduria.gov.co/Pages/Consulta-de-Antecedentes.aspx",
  },
  contraloria: {
    label: "Contraloría",
    url: "https://www.contraloria.gov.co/web/guest/persona-natural",
  },
} as const;
