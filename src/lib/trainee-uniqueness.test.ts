import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockWhere, mockLimit } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockFrom: vi.fn(),
  mockWhere: vi.fn(),
  mockLimit: vi.fn(),
}));

vi.mock("@/db/client", () => ({
  db: () => ({
    select: mockSelect,
  }),
}));

import { checkTraineePhoneAndName } from "./trainee-uniqueness";

describe("checkTraineePhoneAndName", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
  });

  it("rejects duplicate phone numbers", async () => {
    mockWhere.mockReturnValueOnce({ limit: mockLimit });
    mockLimit.mockResolvedValueOnce([{ id: "t-1" }]);

    const error = await checkTraineePhoneAndName({
      phone: " 08012345678 ",
      fullName: "Ada Lovelace",
    });

    expect(error).toBe("This phone number is already in use by another account.");
  });

  it("allows a second trainee with the same full name when phone is unique", async () => {
    mockWhere
      .mockReturnValueOnce({ limit: mockLimit })
      .mockResolvedValueOnce([{ count: 1 }]);
    mockLimit.mockResolvedValueOnce([]);

    const error = await checkTraineePhoneAndName({
      phone: "08012345679",
      fullName: "Ada Lovelace",
    });

    expect(error).toBeNull();
  });

  it("rejects a third trainee with the same full name", async () => {
    mockWhere
      .mockReturnValueOnce({ limit: mockLimit })
      .mockResolvedValueOnce([{ count: 2 }]);
    mockLimit.mockResolvedValueOnce([]);

    const error = await checkTraineePhoneAndName({
      phone: "08012345680",
      fullName: "  Ada   Lovelace ",
    });

    expect(error).toBe("At most two trainees can register with the same full name.");
  });
});
