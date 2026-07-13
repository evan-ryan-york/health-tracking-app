import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProfilePage from "./page";
import { MacroStoreProvider } from "@/lib/store";
import { createSeedState } from "@/lib/seed";
import { loadState, saveState } from "@/lib/storage";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/profile",
}));

beforeEach(() => {
  push.mockClear();
  window.localStorage.clear();
});

/** Render the profile screen over the store, and wait for the store to hydrate. */
async function renderProfile() {
  const user = userEvent.setup();
  render(
    <MacroStoreProvider>
      <ProfilePage />
    </MacroStoreProvider>,
  );
  await screen.findByRole("heading", { name: "Your profile" });
  return user;
}

/** A returning user: the seeded profile is already in storage. */
function seedStorage() {
  const { profile, targets, meals } = createSeedState(new Date());
  saveState({ profile, targets, meals, unit: profile.measurementSystem });
}

const targetsCard = () => screen.getByRole("region", { name: "Estimated daily targets" });

/** Fill the form with a complete metric profile: 34yo male, 80kg, 178cm. */
async function fillMetricProfile(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "Metric" }));
  await user.type(screen.getByLabelText("Age"), "34");
  await user.selectOptions(screen.getByLabelText("Sex (for calc)"), "male");
  await user.type(screen.getByLabelText("Weight (kg)"), "80");
  await user.type(screen.getByLabelText("Height (cm)"), "178");
  await user.selectOptions(
    screen.getByLabelText("Activity level"),
    "moderately_active",
  );
  await user.click(screen.getByRole("radio", { name: "Gain muscle gradually" }));
}

describe("the targets preview", () => {
  it("asks for the missing inputs instead of showing targets for an invented person", async () => {
    await renderProfile();

    expect(targetsCard()).toHaveTextContent(
      "Enter your age, weight and height to see your estimated targets.",
    );
    expect(within(targetsCard()).queryByText("kcal")).not.toBeInTheDocument();
  });

  it("shows live targets as soon as the form holds a real person", async () => {
    const user = await renderProfile();
    await fillMetricProfile(user);

    await waitFor(() => expect(targetsCard()).toHaveTextContent("2960"));
    expect(targetsCard()).toHaveTextContent("160"); // protein
    expect(targetsCard()).toHaveTextContent("379"); // carbs
    expect(targetsCard()).toHaveTextContent("89"); // fat
  });

  it("tracks the unsaved form, so changing the goal moves the numbers", async () => {
    const user = await renderProfile();
    await fillMetricProfile(user);
    await waitFor(() => expect(targetsCard()).toHaveTextContent("2960"));

    await user.click(screen.getByRole("radio", { name: "Lose weight gradually" }));

    await waitFor(() => expect(targetsCard()).toHaveTextContent("2260"));
  });

  it("goes back to asking when a required field is cleared", async () => {
    const user = await renderProfile();
    await fillMetricProfile(user);
    await waitFor(() => expect(targetsCard()).toHaveTextContent("2960"));

    await user.clear(screen.getByLabelText("Weight (kg)"));

    await waitFor(() => expect(targetsCard()).toHaveTextContent("Enter your age, weight"));
  });
});

describe("saving", () => {
  it("refuses an empty form and names every field it needs", async () => {
    const user = await renderProfile();
    await user.click(screen.getByRole("button", { name: "Create profile & see targets" }));

    expect(await screen.findByText("Enter your age.")).toBeInTheDocument();
    expect(screen.getByText("Enter your weight.")).toBeInTheDocument();
    expect(screen.getByText("Enter your height.")).toBeInTheDocument();

    expect(screen.getByLabelText("Age")).toHaveAttribute("aria-invalid", "true");
    expect(push).not.toHaveBeenCalled();
    expect(loadState()?.profile ?? null).toBeNull();
  });

  it("clears a field's error once it is corrected", async () => {
    const user = await renderProfile();
    await user.click(screen.getByRole("button", { name: "Create profile & see targets" }));
    expect(await screen.findByText("Enter your age.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Age"), "34");

    await waitFor(() => expect(screen.queryByText("Enter your age.")).not.toBeInTheDocument());
    expect(screen.getByText("Enter your weight.")).toBeInTheDocument(); // still missing
  });

  it("reports an implausible height in the units on screen", async () => {
    const user = await renderProfile();
    await user.type(screen.getByLabelText("Age"), "34");
    await user.type(screen.getByLabelText("Weight (lb)"), "176");
    await user.type(screen.getByLabelText("Height, feet"), "1");
    await user.click(screen.getByRole("button", { name: "Create profile & see targets" }));

    expect(
      await screen.findByText("Height must be between 3 ft 3 in and 8 ft 2 in."),
    ).toBeInTheDocument();
  });

  it("saves a valid profile, persists it, and returns to the dashboard", async () => {
    const user = await renderProfile();
    await fillMetricProfile(user);
    await user.click(screen.getByRole("button", { name: "Create profile & see targets" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));

    const stored = loadState()!;
    expect(stored.profile).toMatchObject({ age: 34, weightKg: 80, heightCm: 178 });
    expect(stored.targets.calories).toBe(2960);
  });

  it("offers to save, not create, once a profile exists", async () => {
    seedStorage();
    await renderProfile();

    expect(await screen.findByRole("button", { name: "Save profile" })).toBeInTheDocument();
  });

  it("shows a returning user their stored values, in their own unit system", async () => {
    seedStorage();
    await renderProfile();

    await waitFor(() => expect(screen.getByLabelText("Age")).toHaveValue("34"));
    expect(screen.getByLabelText("Weight (lb)")).toHaveValue("176");
    expect(screen.getByLabelText("Height, feet")).toHaveValue("5");
    expect(screen.getByLabelText("Height, inches")).toHaveValue("10");
    expect(targetsCard()).toHaveTextContent("2960");
  });
});
