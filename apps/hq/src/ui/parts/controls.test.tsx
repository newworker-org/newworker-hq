// The controls of a form: a box, a number, one of a few, a list, a line that opens. Each by its name, each by the keys.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Amount, readAmount } from "./Amount.js";
import { Check } from "./Check.js";
import { Choice } from "./Choice.js";
import { Fold } from "./Fold.js";
import { Select } from "./Select.js";

function HeldAmount({ places = 0 }) {
  const [n, setN] = useState(80);
  const bounds = { low: 50, high: 100, places, was: 80 };
  return <Amount label="Eşik" value={n} onChange={setN} {...bounds} />;
}
function HeldFold({ act }: { act: () => void }) {
  const [open, setOpen] = useState(false);
  const side = (
    <button type="button" onClick={act}>
      Geri al
    </button>
  );
  return (
    <Fold name="Kapılar" line="7 kapı" side={side} open={open} onOpen={setOpen}>
      <p>İçi</p>
    </Fold>
  );
}

describe("Check", () => {
  it("is turned by Space and stands still when closed", async () => {
    const on = vi.fn();
    const { rerender } = render(<Check label="Gazete" on={false} onChange={on} />);
    await userEvent.tab();
    await userEvent.keyboard(" ");
    expect(on).toHaveBeenCalledWith(true);
    rerender(<Check label="Gazete" on={false} onChange={on} closed />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Gazete" }));
    expect(on).toHaveBeenCalledTimes(1);
  });
});

describe("Amount", () => {
  const box = () => screen.getByLabelText("Eşik") as HTMLInputElement;

  it("takes a number, says what it was, and brings one out of bounds back when it is left", async () => {
    const user = userEvent.setup();
    render(<HeldAmount />);
    await user.clear(box());
    await user.type(box(), "95");
    expect(screen.getByText("varsayılan 80")).toBeTruthy();
    await user.clear(box());
    await user.type(box(), "7");
    await user.tab();
    expect(box().value).toBe("50");
    await user.clear(box());
    await user.type(box(), "çok");
    await user.tab();
    expect(box().value).toBe("50");
  });

  it("moves with the arrows and reads a comma", async () => {
    const user = userEvent.setup();
    render(<HeldAmount places={2} />);
    await user.click(box());
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}");
    expect(box().value).toBe("81");
    await user.clear(box());
    await user.type(box(), "82,5");
    await user.tab();
    expect(box().value).toBe("82,5");
    expect(readAmount("82,555", 2)).toBeCloseTo(82.56, 1);
    expect(readAmount("", 0)).toBeNull();
    expect(readAmount("-4", 0)).toBeNull();
  });

  it("is a number alone when it can only be read, with the sign where Turkish has it", () => {
    render(<Amount label="Eşik" value={80} unit="%" />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("%80")).toBeTruthy();
  });
});

describe("Choice", () => {
  const options = [
    { key: "az", name: "Az", does: "Birkaç soru" },
    { key: "cok", name: "Çok" },
  ] as const;
  it("is a group with a name; a press chooses", async () => {
    const chosen = vi.fn();
    render(<Choice label="Derinlik" options={[...options]} value="az" onChange={chosen} />);
    expect(screen.getByRole("group", { name: "Derinlik" })).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Az" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "Çok" }));
    expect(chosen).toHaveBeenCalledWith("cok");
  });
});

describe("Select", () => {
  const options = [
    { key: "dur", name: "Durdur" },
    { key: "sor", name: "Bana sor" },
  ] as const;
  it("opens by the keys, chooses, and is a word when it can only be read", async () => {
    const chosen = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Select label="Kalırsa" options={[...options]} value="dur" onChange={chosen} />,
    );
    await user.tab();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("option", { name: "Bana sor" }));
    expect(chosen).toHaveBeenCalledWith("sor");
    rerender(<Select label="Kalırsa" options={[...options]} value="dur" closed />);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("Durdur")).toBeTruthy();
  });
});

describe("Fold", () => {
  it("draws what it holds only while it is open, and an act beside its name is no press on it", async () => {
    const act = vi.fn();
    render(<HeldFold act={act} />);
    expect(screen.queryByText("İçi")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Geri al" }));
    expect(screen.queryByText("İçi")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Kapılar/ }));
    expect(screen.getByText("İçi")).toBeTruthy();
    expect(act).toHaveBeenCalledTimes(1);
  });
});
