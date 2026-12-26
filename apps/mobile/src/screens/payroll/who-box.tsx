import { useState } from "react";

import { GROUP_HUE, CardBox, Face, Line, SmallButton, Tile } from "../staff-days/ui";
import { PickPerson } from "../staff-days/pick-person";
import { payrollCopy as c } from "./copy";
import { groupOf, jobLine, sameNames, underName } from "./data";
import type { PayPerson } from "./data";

/** Who a form is about. With `onPick` it can be changed; without it the person is fixed. */
export function WhoBox({ people, staffId, onPick, sub }: { people: readonly PayPerson[]; staffId: string | null; onPick?: (staffId: string) => void; sub?: string | null }) {
  const [open, setOpen] = useState(false);
  const person = people.find((p) => p.staffId === staffId);
  const twins = sameNames(people);
  return (
    <>
      <CardBox>
        {person ? (
          <Line
            last
            leading={<Face name={person.name} group={groupOf(person)} />}
            title={person.name}
            sub={sub ?? jobLine(person)}
            right={onPick ? <SmallButton title={c.change} onPress={() => setOpen(true)} testID="change-person" /> : null}
          />
        ) : (
          <Line last leading={<Tile icon="person" hue={GROUP_HUE.office} />} title={c.due.pick} onPress={() => setOpen(true)} testID="choose-person" />
        )}
      </CardBox>
      {open && onPick ? (
        <PickPerson
          title={c.due.pick}
          people={people.map((p) => ({ staffId: p.staffId, name: p.name, designation: p.designation, employeeCode: p.employeeCode, group: groupOf(p), note: underName(p, twins.has(p.staffId)) ?? "" }))}
          onPick={(id) => {
            onPick(id);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
