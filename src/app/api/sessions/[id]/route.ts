import { z } from "zod";
import { getDatabase } from "@/db/client";
import { zDeleteSessionPath, zGetSessionPath, zGetSessionResponse } from "@/generated/zod.gen";
import { withContract } from "@/server/http/contract";
import { currentUser } from "@/server/auth/session";
import { toOutingSession } from "@/server/sessions/serialise";
import { deleteDraftSession, getSession } from "@/server/sessions/service";

export const GET = withContract(
  {
    operationId: "getSession",
    path: zGetSessionPath,
    responses: { 200: zGetSessionResponse },
  },
  async ({ path }) => {
    await currentUser("admin");
    return { status: 200, body: toOutingSession(await getSession(getDatabase(), path.id)) };
  },
);

export const DELETE = withContract(
  {
    operationId: "deleteSession",
    path: zDeleteSessionPath,
    responses: { 204: z.undefined() },
  },
  async ({ path }) => {
    await currentUser("admin");
    await deleteDraftSession(getDatabase(), path.id);
    return { status: 204 };
  },
);
