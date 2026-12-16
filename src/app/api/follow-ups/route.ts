import { currentSession } from "@/server/auth/session";
import { getDatabase } from "@/db/client";
import {
  zCreateFollowUpBody,
  zCreateFollowUpResponse,
  zListFollowUpsQuery,
  zListFollowUpsResponse,
} from "@/generated/zod.gen";
import { requireUser, resolveMemberScope } from "@/server/auth/guards";
import { ForbiddenError, ValidationError } from "@/server/http/errors";
import { createFollowUp, listFollowUps } from "@/server/follow-ups/service";
import { withContract } from "@/server/http/contract";
import { toFollowUp } from "@/server/visits/serialise";
import { sameUuid } from "@/lib/uuid";

export const GET = withContract(
  {
    operationId: "listFollowUps",
    query: zListFollowUpsQuery,
    responses: { 200: zListFollowUpsResponse },
  },
  async ({ query }) => {
    /*
     * The removal filters narrow the removed-notes view and mean nothing
     * without it. A bad request is 400 before anyone is asked who they are.
     */
    if (!query.deleted) {
      const stray = (["removedByOthers", "deletedSince"] as const).filter(
        (name) => query[name] !== undefined,
      );
      if (stray.length > 0) {
        throw new ValidationError(
          "Invalid query parameters.",
          stray.map((name) => ({ path: `/${name}`, message: "Only with deleted=true." })),
        );
      }
    }

    if (query.sessionId !== undefined && query.fromSession === false) {
      throw new ValidationError("Invalid query parameters.", [
        { path: "/sessionId", message: "Not with fromSession=false." },
      ]);
    }

    const session = await currentSession();
    const user = requireUser(session);
    const { limit, offset } = query;

    /*
     * A member may filter to their own notes but not to anyone else's;
     * resolveMemberScope raises 403 rather than quietly widening the view.
     * Notes on a household stay visible to everyone who can reach the unit,
     * which is the point of writing them down.
     */
    if (query.authorId !== undefined) {
      resolveMemberScope(session, query.authorId);
    }

    /*
     * Removed notes are an admin's audit trail. A member may read only their
     * own, to learn that a suggestion was not added and why.
     */
    const ownNotes = query.authorId !== undefined && sameUuid(query.authorId, user.id);
    if (query.deleted && user.role !== "admin" && !ownNotes) {
      throw new ForbiddenError("Only an admin can see removed follow-ups.");
    }

    const { rows, total } = await listFollowUps(getDatabase(), {
      limit,
      offset,
      ...(query.householdId === undefined ? {} : { householdId: query.householdId }),
      ...(query.authorId === undefined ? {} : { authorId: query.authorId }),
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.outstanding === undefined ? {} : { outstanding: query.outstanding }),
      ...(query.dueBefore === undefined ? {} : { dueBefore: query.dueBefore }),
      deleted: query.deleted,
      ...(query.removedByOthers === undefined ? {} : { removedByOthers: query.removedByOthers }),
      ...(query.deletedSince === undefined ? {} : { deletedSince: query.deletedSince }),
      ...(query.sessionId === undefined ? {} : { sessionId: query.sessionId }),
      ...(query.fromSession === undefined ? {} : { fromSession: query.fromSession }),
      ...(query.createdSince === undefined ? {} : { createdSince: query.createdSince }),
      ...(query.createdBefore === undefined ? {} : { createdBefore: query.createdBefore }),
    });

    return {
      status: 200,
      body: {
        data: rows.map(toFollowUp),
        pagination: { limit, offset, total, hasMore: offset + rows.length < total },
      },
    };
  },
);

export const POST = withContract(
  {
    operationId: "createFollowUp",
    body: zCreateFollowUpBody,
    responses: { 201: zCreateFollowUpResponse },
  },
  async ({ body }) => {
    const user = requireUser(await currentSession());
    // The caller's role decides: an admin lists it, a member suggests it.
    const created = await createFollowUp(
      getDatabase(),
      {
        householdId: body.householdId,
        visitId: body.visitId,
        note: body.note,
        dueDate: body.dueDate,
      },
      { id: user.id, role: user.role },
    );
    return { status: 201, body: toFollowUp(created) };
  },
);
