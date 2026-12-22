import { COOKIE_NAME } from "@shared/const";
import { ADMIN_EMAILS_LIST } from "../shared/authRouting";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { janIARouter } from "./routers/janIA";
import { githubRouter } from "./routers/github";
import { imagesRouter } from "./routers/images";
import { agentRouter } from "./routers/agent";
import { affiliatesRouter } from "./routers/affiliates";
import { leadsRouter } from "./routers/leads";
import { propertiesRouter } from "./routers/properties";
import { agendaRouter } from "./routers/agenda";
import { matchingRouter } from "./routers/matching";
import { billingRouter } from "./routers/billing";
import { crmRouter } from "./routers/crm";
import { emailAutomationRouter } from "./routers/emailAutomation";
import { whatsappInboxRouter } from "./routers/whatsappInbox";
import { operationCommissionRouter } from "./routers/operationCommission";
import { bolsaPilotRouter } from "./routers/bolsaPilot";
import { publicProcedure, router } from "./_core/trpc";
import { z } from "zod";
import { upsertUser, getUserByOpenId } from "./db";
import { sdk } from "./_core/sdk";

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const appRouter = router({
  system: systemRouter,
  agent: agentRouter,
  affiliates: affiliatesRouter,
  leads: leadsRouter,
  properties: propertiesRouter,
  agenda: agendaRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      if (cookieOptions.domain) {
        const { domain: _omitDomain, ...hostOnlyOptions } = cookieOptions;
        ctx.res.clearCookie(COOKIE_NAME, { ...hostOnlyOptions, maxAge: -1 });
      }
      return {
        success: true,
      } as const;
    }),
    loginWithSupabaseToken: publicProcedure
      .input(z.object({ accessToken: z.string() }))
      .mutation(async ({ input, ctx }) => {
        try {
          const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://knzmpoprlmbonejshfys.supabase.co";
          const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtuem1wb3BybG1ib25lanNoZnlzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYwMjYyMjQsImV4cCI6MjA5MTYwMjIyNH0.yZ3AV1Rt2rmDuP61CA2rJRILpw__vwAJWp3xJUNj_FY";

          console.log("[Auth] Validando token en Supabase:", supabaseUrl);
          const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
            headers: {
              Authorization: `Bearer ${input.accessToken}`,
              apikey: supabaseAnonKey,
            },
          });

          if (!response.ok) {
            const text = await response.text();
            console.error("[Auth] Supabase validation failed:", response.status, text);
            throw new Error("Invalid Supabase token");
          }

          const userData = await response.json();
          const email = userData.email;
          const openId = userData.id;
          const name = userData.user_metadata?.full_name || userData.user_metadata?.name || email.split("@")[0];
          const rawWaPhone = userData.user_metadata?.whatsapp_phone || userData.user_metadata?.phone || null;
          const { normalizePhoneToE164 } = await import("./_core/whatsappLinkService");
          const normalizedWaPhone = normalizePhoneToE164(rawWaPhone);

          const signedInAt = new Date();
          await upsertUser({
            openId,
            name,
            email,
            loginMethod: "supabase",
            lastSignedIn: signedInAt,
            ...(normalizedWaPhone ? { whatsappPhoneE164: normalizedWaPhone } as any : {}),
          });

          let user = await getUserByOpenId(openId);
          if (!user) {
            throw new Error("Failed to retrieve user after upsert");
          }
          if (user.email && ADMIN_EMAILS_LIST.includes(user.email.toLowerCase()) && (user.role as string) !== "admin") {
            await upsertUser({ openId, role: "admin", lastSignedIn: signedInAt });
            user = { ...user, role: "admin" };
          }

          const sessionToken = await sdk.createSessionToken(openId, {
            name: name,
            expiresInMs: ONE_YEAR_MS,
          });

          const cookieOptions = getSessionCookieOptions(ctx.req);
          ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

          return {
            success: true,
            user,
            sessionToken,
          };
        } catch (error) {
          console.error("[Auth] loginWithSupabaseToken error:", error);
          throw error;
        }
      }),
  }),
  janIA: janIARouter,
  matching: matchingRouter,
  billing: billingRouter,
  crm: crmRouter,
  emailAutomation: emailAutomationRouter,
  whatsappInbox: whatsappInboxRouter,
  operationCommission: operationCommissionRouter,
  bolsaPilot: bolsaPilotRouter,
  github: githubRouter,
  images: imagesRouter,

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;
