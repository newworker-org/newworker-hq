// Kişiler: who is in, what each may do, and the invitation of one more.

import { type WorkPeople, type WorkRole, workInvited, workPeople } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { z } from "zod";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Select } from "../../ui/parts/Select.js";
import { toasts } from "../../ui/parts/Toast.js";
import { peopleQuery, refusalOf, useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { Ask } from "../kit/Ask.js";
import { Box } from "../kit/Box.js";
import { Page } from "../kit/Page.js";
import { Panel } from "../kit/Panel.js";
import { Word } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { useFrame } from "../Shell.js";
import { date, when } from "../say.js";
import { failure, W } from "../words.js";

type Person = WorkPeople["people"][number];
type Invited = WorkPeople["invited"][number];
type Roles = WorkPeople["roles"];

export function People() {
  useWay([{ label: W.pages.people }]);
  const { can } = useFrame();
  const people = useQuery(peopleQuery);
  const [inviting, setInviting] = useState(false);
  /** The invitations of this visit whose mail did not go out, by address. */
  const [unsent, setUnsent] = useState<string[]>([]);
  const told = (email: string, sent: boolean) => {
    setUnsent((list) => [...list.filter((one) => one !== email), ...(sent ? [] : [email])]);
    toasts.show({
      line: sent ? `Davet gönderildi: ${email}` : "Davet yazıldı, e-posta gönderilemedi.",
    });
  };
  return (
    <Page
      title={W.pages.people}
      acts={
        can.manage && <Button kind="main" label="Kişi davet et" onPress={() => setInviting(true)} />
      }
    >
      <Ask of={people} rows={6}>
        {(data) => (
          <>
            <Everyone people={data.people} roles={data.roles} />
            {data.invited.length > 0 && (
              <Waiting invited={data.invited} roles={data.roles} unsent={unsent} onSent={told} />
            )}
            <May roles={data.roles} />
            {inviting && (
              <Invite roles={data.roles} onSent={told} onClose={() => setInviting(false)} />
            )}
          </>
        )}
      </Ask>
    </Page>
  );
}

const nameOf = (roles: Roles, role: WorkRole | null) =>
  roles.find((one) => one.key === role)?.name ?? "Rolü yok";

function Everyone({ people, roles }: { people: Person[]; roles: Roles }) {
  const { can } = useFrame();
  const send = useSend<{ id: string; role: WorkRole }, WorkPeople>(
    workPeople,
    ({ id }) => `people/${encodeURIComponent(id)}/role`,
    "POST",
    ({ role }) => ({ role }),
  );
  const columns: Column<Person>[] = [
    {
      key: "name",
      head: "Ad",
      cell: (p) => (
        <span className="grid min-w-0">
          <span className="truncate font-medium text-paper" title={p.name}>
            {p.name}
            {p.you && <span className="font-normal text-grey-5"> (siz)</span>}
          </span>
          {p.email && <span className="lbl-plain truncate text-grey-5">{p.email}</span>}
        </span>
      ),
    },
    { key: "title", head: "Görevi", cell: (p) => p.title, wide: "w-52", extra: true },
    {
      key: "role",
      head: "Rol",
      cell: (p) =>
        can.manage && !p.you && p.role ? (
          <Select
            label={`${p.name}: rol`}
            value={p.role}
            options={roles.map((one) => ({ key: one.key, name: one.name }))}
            onChange={(role) =>
              send.mutate(
                { id: p.id, role },
                {
                  onSuccess: () =>
                    toasts.show({ line: `${p.name}: rol artık ${nameOf(roles, role)}.` }),
                  onError: (error) => toasts.show({ line: failure(refusalOf(error)) }),
                },
              )
            }
          />
        ) : (
          nameOf(roles, p.role)
        ),
      wide: "w-40",
      phone: true,
      acts: true,
    },
    {
      key: "seen",
      head: "Son görülme",
      cell: (p) => (p.lastSeen ? when(p.lastSeen) : "Henüz girmedi"),
      wide: "w-32",
      right: true,
    },
  ];
  return (
    <Panel title={W.pages.people} count={people.length}>
      <Table label={W.pages.people} rows={people} columns={columns} keyOf={(p) => p.id} tall />
    </Panel>
  );
}

type Given = { name: string; email: string; role: WorkRole };
/** An invitation. One that is still open for the same address is replaced. */
const useInvite = () =>
  useSend<Given, z.infer<typeof workInvited>>(workInvited, () => "people/invite");

function Waiting({
  invited,
  roles,
  unsent,
  onSent,
}: {
  invited: Invited[];
  roles: Roles;
  unsent: string[];
  onSent: (email: string, sent: boolean) => void;
}) {
  const { can } = useFrame();
  const invite = useInvite();
  const withdraw = useSend<string, WorkPeople>(
    workPeople,
    (id) => `people/invite/${encodeURIComponent(id)}/withdraw`,
    "POST",
    () => ({}),
  );
  const said = (error: unknown) => toasts.show({ line: failure(refusalOf(error)) });
  const again = ({ name, email, role }: Invited) =>
    void invite.mutateAsync({ name, email, role }).then((next) => onSent(email, next.sent), said);
  const back = (one: Invited) =>
    void withdraw
      .mutateAsync(one.id)
      .then(() => toasts.show({ line: `Davet geri çekildi: ${one.email}` }), said);
  const columns: Column<Invited>[] = [
    {
      key: "name",
      head: "Ad",
      cell: (p) => (
        <span className="grid min-w-0">
          <span className="truncate text-paper">{p.name}</span>
          <span className="lbl-plain truncate text-grey-5">
            {unsent.includes(p.email) && (
              <Word tone="bad">Davet yazıldı, e-posta gönderilemedi. </Word>
            )}
            {p.email}
          </span>
        </span>
      ),
    },
    { key: "role", head: "Rol", cell: (p) => nameOf(roles, p.role), wide: "w-40" },
    {
      key: "until",
      head: "Davet son günü",
      cell: (p) => date(p.until),
      wide: "w-36",
      right: true,
    },
    ...(can.manage
      ? [
          {
            key: "acts",
            head: "Davet",
            cell: (p: Invited) => (
              <span className="flex justify-end gap-2 max-rail:flex-col max-rail:py-2">
                <Button
                  size="S"
                  label="Geri çek"
                  loading={withdraw.isPending && withdraw.variables === p.id}
                  onPress={() => back(p)}
                />
                <Button
                  size="S"
                  label="Yeniden gönder"
                  loading={invite.isPending && invite.variables?.email === p.email}
                  onPress={() => again(p)}
                />
              </span>
            ),
            wide: "w-64 max-rail:w-40",
            right: true,
            acts: true,
            phone: true,
          },
        ]
      : []),
  ];
  return (
    <Panel title="Davet bekleyenler" count={invited.length}>
      <Table label="Davet bekleyenler" rows={invited} columns={columns} keyOf={(p) => p.id} tall />
    </Panel>
  );
}

function May({ roles }: { roles: Roles }) {
  return (
    <Panel title="Roller neler yapar">
      <div className="grid grid-cols-3 max-bar:grid-cols-1">
        {roles.map((role) => (
          <div key={role.key} className="grid content-start gap-2 border-grey-2 p-4">
            <h3 className="font-medium text-paper">{role.name}</h3>
            <ul className="grid gap-1 text-grey-6">
              {role.may.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Invite({
  roles,
  onSent,
  onClose,
}: {
  roles: Roles;
  onSent: (email: string, sent: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkRole>("viewer");
  const send = useInvite();
  const ready = name.trim().length > 0 && /.+@.+\..+/.test(email.trim());
  const go = () =>
    ready &&
    send.mutate(
      { name: name.trim(), email: email.trim(), role },
      {
        onSuccess: ({ sent }) => {
          onSent(email.trim(), sent);
          onClose();
        },
      },
    );
  return (
    <Box
      open
      onClose={onClose}
      title="Kişi davet et"
      foot={
        <>
          <Button label="Geri" onPress={onClose} />
          <Button
            kind="main"
            label="Davet gönder"
            closed={!ready}
            loading={send.isPending}
            onPress={go}
          />
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Adı ve soyadı" value={name} onChange={setName} onSend={go} max={200} />
        <Field label="E-posta adresi" value={email} onChange={setEmail} onSend={go} max={254} />
        <Select
          wide
          showLabel
          label="Rol"
          value={role}
          onChange={setRole}
          options={roles.map((one) => ({ key: one.key, name: one.name }))}
        />
        <p className="text-grey-5">{roles.find((one) => one.key === role)?.may.join(", ")}</p>
        {send.error && (
          <p role="alert" className="text-(--nw-late-word)">
            {failure(refusalOf(send.error))}
          </p>
        )}
      </div>
    </Box>
  );
}
