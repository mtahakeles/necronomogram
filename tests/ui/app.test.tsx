// @vitest-environment jsdom
// Validates: studio UI smoke test (demo entry point is visible on first load)
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { App } from "../../src/ui/App.js";

describe("App", () => {
  it("shows the demo button and the disclaimer on first load", () => {
    render(<App />);
    expect(screen.getByRole("button", { name: "Load the heart disease demo" })).toBeTruthy();
    expect(screen.getByText(/Not for clinical decisions without validation/)).toBeTruthy();
  });
});
