import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StorageBanner } from "./StorageBanner";

describe("StorageBanner", () => {
  it("renders nothing when there is no storage error", () => {
    const { container } = render(<StorageBanner message="" onDismiss={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("announces the failure to save", () => {
    render(<StorageBanner message="Couldn't save to this browser's storage." onDismiss={vi.fn()} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn't save to this browser's storage.");
  });

  it("can be dismissed", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(<StorageBanner message="Couldn't save." onDismiss={onDismiss} />);

    await user.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
