import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const agentProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;
    if (!ctx.user) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    }
    const rbac = (ctx.user as any).rbacRole || "";
    const allowed =
      ctx.user.role === "admin" ||
      ctx.user.role === "agent" ||
      rbac === "AGENT" ||
      rbac === "AGENCY_ADMIN" ||
      rbac === "SUPERADMIN";
    if (!allowed) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Se requiere una cuenta de agente verificada para realizar esta acción.",
      });
    }
    return next({ ctx: { ...ctx, user: ctx.user } });
  }),
);

export const agencyAdminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;
    if (!ctx.user) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    }
    const rbac = (ctx.user as any).rbacRole || "";
    const allowed =
      ctx.user.role === "admin" ||
      rbac === "AGENCY_ADMIN" ||
      rbac === "SUPERADMIN" ||
      Boolean(ctx.user.defaultAgencyId);
    if (!allowed) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Se requieren permisos de administrador de inmobiliaria.",
      });
    }
    return next({ ctx: { ...ctx, user: ctx.user } });
  }),
);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
