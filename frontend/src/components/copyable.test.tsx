import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Copyable } from "./copyable";

afterEach(() => vi.restoreAllMocks());

const removeClipboard = () => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

describe("Copyable", () => {
  it("copies with the Clipboard API", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<Copyable text="shipwake update" />);
    await user.click(screen.getByRole("button", { name: "Copy shipwake update" }));
    expect(writeText).toHaveBeenCalledWith("shipwake update");
    expect(screen.getByRole("status")).toHaveTextContent("Copied");
  });

  it("falls back to execCommand on plain http, where the Clipboard API does not exist", async () => {
    const user = userEvent.setup();
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    removeClipboard();
    const exec = vi.fn(() => true);
    document.execCommand = exec;
    render(<Copyable text="sudo tailscale up" />);
    await user.click(screen.getByRole("button", { name: "Copy sudo tailscale up" }));
    expect(exec).toHaveBeenCalledWith("copy");
    expect(screen.getByRole("status")).toHaveTextContent("Copied");
    if (original) Object.defineProperty(navigator, "clipboard", original);
  });

  it("selects the text and says to press Ctrl+C when both fail", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    removeClipboard();
    document.execCommand = () => false;
    render(<Copyable text="gh auth login" />);
    await user.click(screen.getByRole("button", { name: "Copy gh auth login" }));
    expect(screen.getByRole("status")).toHaveTextContent("Selected — press Ctrl+C (⌘C on a Mac) to copy.");
    expect(getSelection()?.toString()).toBe("gh auth login");
    // the hint stays long enough to act on it, then goes
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    vi.useRealTimers();
    if (original) Object.defineProperty(navigator, "clipboard", original);
  });
});
