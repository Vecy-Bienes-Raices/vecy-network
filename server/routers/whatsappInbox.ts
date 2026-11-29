import { z } from "zod";
import { adminProcedure, router } from "../_core/trpc";
import {
  getWhatsAppInboxOverview,
  getWhatsAppInboxPairingInfo,
  getWhatsAppInboxThread,
  listWhatsAppInboxChats,
  refreshWhatsAppInboxQr,
  requestWhatsAppInboxPairingCode,
  sendWhatsAppInboxAdminMessage,
  syncParticipatingGroupsFromBot,
  toggleWhatsAppInboxTakeover,
} from "../_core/whatsappInboxService";

export const whatsappInboxRouter = router({
  getStatus: adminProcedure.query(async () => {
    return getWhatsAppInboxOverview();
  }),

  syncGroups: adminProcedure
    .input(
      z
        .object({
          forceRefresh: z.boolean().optional(),
        })
        .optional(),
    )
    .mutation(async ({ input }) => {
      return syncParticipatingGroupsFromBot(Boolean(input?.forceRefresh));
    }),

  listChats: adminProcedure
    .input(
      z
        .object({
          filter: z.enum(["all", "official", "external", "dm", "unread"]).default("all"),
          search: z.string().max(120).optional(),
          limit: z.number().min(10).max(250).default(150),
        })
        .optional(),
    )
    .query(async ({ input }) => {
      return listWhatsAppInboxChats(input);
    }),

  getThread: adminProcedure
    .input(
      z.object({
        chatJid: z.string().min(3).max(255),
        limit: z.number().min(10).max(200).default(80),
      }),
    )
    .query(async ({ input }) => {
      return getWhatsAppInboxThread(input);
    }),

  sendMessage: adminProcedure
    .input(
      z.object({
        chatJid: z.string().min(3).max(255),
        text: z.string().trim().min(1).max(4000),
        activateTakeover: z.boolean().optional().default(true),
        confirmExternalGroup: z.boolean().optional().default(false),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return sendWhatsAppInboxAdminMessage({
        chatJid: input.chatJid,
        text: input.text,
        adminEmail: ctx.user.email || ctx.user.name || "superadmin@vecygroup.com",
        activateTakeover: input.activateTakeover,
        confirmExternalGroup: input.confirmExternalGroup,
      });
    }),

  toggleTakeover: adminProcedure
    .input(
      z.object({
        chatJid: z.string().min(3).max(255),
        paused: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      return toggleWhatsAppInboxTakeover(input);
    }),

  getPairingInfo: adminProcedure.query(async () => {
    return getWhatsAppInboxPairingInfo();
  }),

  refreshQr: adminProcedure
    .input(
      z
        .object({
          confirmReconnect: z.boolean().optional().default(false),
        })
        .optional(),
    )
    .mutation(async ({ input }) => {
      return refreshWhatsAppInboxQr(Boolean(input?.confirmReconnect));
    }),

  requestPairingCode: adminProcedure
    .input(
      z.object({
        phone: z.string().min(10).max(20),
        confirmReconnect: z.boolean().optional().default(false),
      }),
    )
    .mutation(async ({ input }) => {
      return requestWhatsAppInboxPairingCode(input.phone, Boolean(input?.confirmReconnect));
    }),
});
