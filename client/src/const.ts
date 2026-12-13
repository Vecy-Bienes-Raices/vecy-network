import { buildLoginPath } from "@shared/authRouting";

export { COOKIE_NAME, ONE_YEAR_MS, VECY_VERSION, VECY_VERSION_LABEL, VECY_CORE_VERSION_LABEL } from "@shared/const";

export const JANIA_AVATAR_URL = "/assets/jania/avatar-2027.webp?v=34.69";

// Generate login URL at runtime so redirect URI reflects the current origin.
export const getLoginUrl = (redirectPath?: string) => {
  const currentOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
  return buildLoginPath(redirectPath, currentOrigin);
};
