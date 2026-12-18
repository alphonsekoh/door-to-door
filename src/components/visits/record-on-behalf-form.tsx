"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import { useRef, useState, type RefObject } from "react";
import { InterestPicker } from "@/components/ui/interest-picker";
import { OutcomeOnlyNote } from "@/components/visits/outcome-only-note";
import { NotSavedDialog } from "@/components/ui/not-saved-dialog";
import { Sheet, SheetActions, SheetPresence } from "@/components/ui/sheet";
import type { Block, InterestLevel, RecordedVisit, User } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import {
  type NotSaved,
  type NotSavedField,
  type Refusal,
  UNIT_REFUSAL,
  VISIT_NOT_SAVED,
  notSavedByForm,
  notSavedFromServer,
  notSavedLine,
} from "@/lib/not-saved";
import { normaliseUnitNumber, unitNumberFault } from "@/lib/units/unit-number";
import { uuidv7 } from "@/lib/uuid";
import { isOutcomeOnly, keepOutcomeOnly } from "@/lib/visits/outcome-only";

/* In the order the form shows them. */
const FIELDS = [
  "memberId",
  "blockId",
  "unitNumber",
  "interestLevel",
] as const satisfies readonly NotSavedField[];

/*
 * An admin entering a record someone else made - phoned in from a corridor, or
 * written on paper because the phone was dead.
 *
 * The member is named explicitly rather than defaulting to the admin. A record
 * filed under the wrong person is worse than no record: it sends the next
 * visitor to ask the wrong colleague what happened at that door.
 */
export function RecordOnBehalfForm({
  members,
  blocks,
  onRecorded,
  onClose,
}: {
  members: User[];
  blocks: Block[];
  /* With the unit as sent: the answer names the household by id only. */
  onRecorded: (visit: RecordedVisit, unitNumber: string) => void;
  onClose: () => void;
}) {
  const [memberId, setMemberId] = useState("");
  const [blockId, setBlockId] = useState(blocks[0]?.id ?? "");
  const [unitNumber, setUnitNumber] = useState("");
  const [interestLevel, setInterestLevel] = useState<InterestLevel | null>(null);
  const [description, setDescription] = useState("");
  const outcomeOnly = interestLevel !== null && isOutcomeOnly(interestLevel);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notSaved, setNotSaved] = useState<NotSaved | null>(null);
  /* Where OK on the Not saved dialog sends focus. */
  const memberField = useRef<HTMLSelectElement>(null);
  const blockField = useRef<HTMLSelectElement>(null);
  const unitField = useRef<HTMLInputElement>(null);
  const firstInterest = useRef<HTMLInputElement>(null);
  /* Back on Save, inside the sheet, from the page it fell to. Where the
     server's refusal opens Not saved, it then opens from Save, and its OK
     still goes to the field it names (D-119-15). */
  const { notePress, giveBack: saveGiveBack } = usePressFocus();
  const said = useFailureInView<HTMLParagraphElement>(failure);
  const fieldRefs: Partial<Record<NotSavedField, RefObject<HTMLElement | null>>> = {
    memberId: memberField,
    blockId: blockField,
    unitNumber: unitField,
    interestLevel: firstInterest,
  };

  /* Asked before a flick or a stray tap loses a record typed in from paper. */
  const discard =
    unitNumber.trim() === "" && description.trim() === ""
      ? undefined
      : { title: "Discard this visit?", detail: "What you typed has not been saved." };

  async function save(): Promise<void> {
    const unitFault = unitNumberFault(unitNumber);
    if (memberId === "" || blockId === "" || unitFault !== null || interestLevel === null) {
      const refused: Refusal[] = [];
      if (memberId === "") refused.push("memberId");
      if (blockId === "") refused.push("blockId");
      if (unitFault !== null) refused.push(UNIT_REFUSAL[unitFault]);
      if (interestLevel === null) refused.push("interestLevel");
      const found = notSavedByForm(refused, FIELDS);
      // A unit too long was given, so asking for one would not say why.
      setFailure(
        found === null || unitFault !== "too_long"
          ? "Choose a member, a block, a unit and an interest level."
          : notSavedLine(found),
      );
      setNotSaved(found);
      return;
    }

    notePress();
    setFailure(null);
    setSaving(true);
    const unit = normaliseUnitNumber(unitNumber);
    try {
      const visit = await apiFetch<RecordedVisit>("/visits", {
        method: "POST",
        body: JSON.stringify(
          keepOutcomeOnly({
            id: uuidv7(),
            blockId,
            unitNumber: unit,
            interestLevel,
            description,
            memberId,
            clientCreatedAt: new Date().toISOString(),
          }),
        ),
      });
      onRecorded(visit, unit);
    } catch (error) {
      const refused = notSavedFromServer(error, FIELDS);
      setFailure(
        refused !== null
          ? notSavedLine(refused)
          : failureLine(error, "Could not record that visit."),
      );
      setNotSaved(refused);
      saveGiveBack();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Sheet
        label="Record on behalf of a member"
        title="Record for a member"
        onClose={onClose}
        discard={discard}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          noValidate
          className="space-y-4 pt-2"
        >
          <div>
            <label htmlFor="behalf-member" className="mb-1 block text-body font-medium">
              Recorded by
            </label>
            <select
              ref={memberField}
              id="behalf-member"
              value={memberId}
              onChange={(event) => {
                setMemberId(event.target.value);
              }}
              className="h-12 min-h-12 field"
            >
              <option value="">Choose a member</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name ?? member.email}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="behalf-block" className="mb-1 block text-body font-medium">
              Block
            </label>
            <select
              ref={blockField}
              id="behalf-block"
              value={blockId}
              onChange={(event) => {
                setBlockId(event.target.value);
              }}
              className="h-12 min-h-12 field"
            >
              {blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  Blk {block.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="behalf-unit" className="mb-1 block text-body font-medium">
              Unit number
            </label>
            <input
              ref={unitField}
              id="behalf-unit"
              value={unitNumber}
              onChange={(event) => {
                setUnitNumber(event.target.value);
              }}
              placeholder="#05-123"
              autoComplete="off"
              className="min-h-12 field"
            />
          </div>

          <div>
            <p className="mb-1 text-body font-medium">Interest level</p>
            <InterestPicker
              value={interestLevel}
              onChange={setInterestLevel}
              firstRef={firstInterest}
            />
          </div>

          <OutcomeOnlyNote show={outcomeOnly} typed={description.trim() !== ""} notesOnly />

          {outcomeOnly ? null : (
            <div>
              <label htmlFor="behalf-notes" className="mb-1 block text-body font-medium">
                Notes
              </label>
              <textarea
                id="behalf-notes"
                rows={3}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                }}
                className="field py-2"
              />
            </div>
          )}

          {/* Beside Save, out of its bar, as in the amend sheet (D-225-1):
              said atop the form, it was scrolled away from where Save is
              pressed. */}
          {failure === null ? null : (
            <p ref={said} role="alert" className="notice-danger">
              {failure}
            </p>
          )}

          <SheetActions>
            <button
              type="submit"
              disabled={saving}
              className="min-h-14 w-full btn-primary rounded-xl text-title font-semibold"
            >
              <BusyLabel busy={saving} label="Save the record" busyLabel="Saving…" />
            </button>
          </SheetActions>
        </form>
      </Sheet>
      {/* Beside the sheet, not in it, as Sheet keeps its own confirmation. */}
      <SheetPresence>
        {notSaved === null ? null : (
          <NotSavedDialog
            lead={VISIT_NOT_SAVED}
            reasons={notSaved.reasons}
            returnFocus={notSaved.field === null ? undefined : fieldRefs[notSaved.field]}
            onDismiss={() => {
              setNotSaved(null);
            }}
          />
        )}
      </SheetPresence>
    </>
  );
}
