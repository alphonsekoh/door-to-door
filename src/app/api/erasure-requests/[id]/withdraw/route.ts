import { getDatabase } from "@/db/client";
import {
  zWithdrawErasureRequestBody,
  zWithdrawErasureRequestPath,
  zWithdrawErasureRequestResponse,
} from "@/generated/zod.gen";
import { currentUser } from "@/server/auth/session";
import { withContract } from "@/server/http/contract";
import { withdrawErasureRequest } from "@/server/privacy/requests";
import { toErasureRequest } from "@/server/privacy/serialise";

/* Taking a request back is an admin's alone, as carrying it out is (#282). */
export const POST = withContract(
  {
    operationId: "withdrawErasureRequest",
    path: zWithdrawErasureRequestPath,
    body: zWithdrawErasureRequestBody,
    responses: { 200: zWithdrawErasureRequestResponse },
  },
  async ({ path, body }) => {
    const admin = await currentUser("admin");
    const request = await withdrawErasureRequest(
      getDatabase(),
      path.id,
      body.reason,
      { id: admin.id, role: "admin" },
      new Date(),
    );
    return { status: 200, body: toErasureRequest(request) };
  },
);
