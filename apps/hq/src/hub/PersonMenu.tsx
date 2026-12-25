// The person's mark at the end of the bar, and the small menu behind it: who is signed in, and the way out. It stays
// open while it signs out, so that a try that failed is said where it was made.

import { Menu } from "@base-ui/react/menu";
import { useMutation } from "@tanstack/react-query";
import { LAYER } from "../ui/layers.js";
import { look, press } from "../ui/parts/state.js";
import { Face, nameOf, type Person } from "./People.js";
import { W } from "./words.js";

export function PersonMenu({
  person,
  onSignOut,
}: {
  person: Person;
  onSignOut: () => Promise<void>;
}) {
  const out = useMutation({ mutationFn: onSignOut });
  return (
    <Menu.Root onOpenChange={(open) => open && out.reset()}>
      <Menu.Trigger
        aria-label={nameOf(person)}
        onPointerDown={press.onPointerDown}
        className={`flex-none cursor-pointer ${look.focus}`}
      >
        <Face person={person} quiet />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={8} className={LAYER.menu}>
          <Menu.Popup
            className={`w-60 border border-grey-3 bg-grey-1 text-paper outline-none rise-in ${look.closing}`}
          >
            <Menu.Group>
              <Menu.GroupLabel className="grid border-b border-grey-2 px-4 py-3">
                <span className="truncate font-medium">{nameOf(person)}</span>
                {person.title && <span className="truncate text-grey-5">{person.title}</span>}
              </Menu.GroupLabel>
              <Menu.Item
                closeOnClick={false}
                disabled={out.isPending}
                onClick={() => out.mutate()}
                className="flex h-11 cursor-pointer items-center px-4 -outline-offset-2 data-[highlighted]:bg-grey-2"
              >
                {out.isPending ? W.signingOut : W.signOut}
              </Menu.Item>
            </Menu.Group>
            {out.isError && (
              <p role="alert" className="border-t border-grey-2 px-4 py-3 text-(--nw-late-word)">
                {W.notSignedOut}
              </p>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
