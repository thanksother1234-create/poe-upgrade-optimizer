import { expect, it } from "vitest";
import { linkIssue } from "./build-import";

it("diagnoses unsupported hosts and invalid IDs without guessing code prefixes", () => {
  for (const value of ["https://pobb.in.other.invalid/a", "https://other.invalid/a", "https://pobb.in/", "https://pobb.in/a!"]) {
    expect(linkIssue(value)).toBeTruthy();
  }
  for (const value of ["https://www.pobb.in/Ab-1_", " http://pobb.in/id/raw ", "not-a-build", "abc+/==", "<PathOfBuilding/>"]) {
    expect(linkIssue(value)).toBe("");
  }
});
