import { getDatabase } from "@/db/client";
import {
  zListHouseholdsOnFollowUpListQuery,
  zListHouseholdsOnFollowUpListResponse,
} from "@/generated/zod.gen";
import { toBlock } from "@/server/blocks/serialise";
import { currentUser } from "@/server/auth/session";
import { listHouseholdsOnFollowUpList } from "@/server/follow-ups/listed-households";
import { withContract } from "@/server/http/contract";
import { toFollowUp, toHousehold, toVisit } from "@/server/visits/serialise";

/*
 * The follow-up list by household, for an admin planning a session.
 * Admin-only, like the picking it serves.
 */
export const GET = withContract(
  {
    operationId: "listHouseholdsOnFollowUpList",
    query: zListHouseholdsOnFollowUpListQuery,
    responses: { 200: zListHouseholdsOnFollowUpListResponse },
  },
  async ({ query }) => {
    await currentUser("admin");
    const { limit, offset } = query;

    const { rows, total } = await listHouseholdsOnFollowUpList(getDatabase(), { limit, offset });

    return {
      status: 200,
      body: {
        data: rows.map((row) => ({
          household: toHousehold(row.household),
          block: toBlock(row.block),
          notes: row.notes.map(toFollowUp),
          latestVisit: row.latestVisit === null ? null : toVisit(row.latestVisit),
        })),
        pagination: { limit, offset, total, hasMore: offset + rows.length < total },
      },
    };
  },
);
