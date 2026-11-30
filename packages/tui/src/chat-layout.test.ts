// Where the chat shows (DIPO-526, spec P7): the panel where the room keeps its own minimum width
// beside 56 columns, the strip from 100 columns, the line below, the dock while it has the keyboard.
// Widths are the Frame's, one less than the terminal's columns.

import { describe, expect, it } from "bun:test";

import { type ChatRoom, chatPlacement, panelWidth } from "./chat-layout";

const at = (room: ChatRoom, width: number, focused = false, shown = true) =>
  chatPlacement({ room, width, shown, focused });

describe("the chat's place", () => {
  it("shows the Desk's panel at 154 and its strip at 153", () => {
    expect(panelWidth("desk")).toBe(154);
    expect(at("desk", 154)).toBe("panel");
    expect(at("desk", 153)).toBe("strip");
  });

  it("shows the Queue's panel at 168 and its strip at 167", () => {
    expect(at("queue", 168)).toBe("panel");
    expect(at("queue", 167)).toBe("strip");
    expect(at("retro", 168)).toBe("panel");
    expect(at("run", 152)).toBe("panel");
  });

  it("shows the line in every room at 99 and the strip from 100", () => {
    for (const room of ["desk", "floor", "run", "queue", "story", "retro", "roles"] as const) {
      expect(at(room, 99)).toBe("line");
      expect(at(room, 100)).toBe("strip");
    }
  });

  it("docks the strip while the chat has the keyboard, never below 100, and hides it on request", () => {
    expect(at("queue", 112, true)).toBe("dock");
    expect(at("desk", 154, true)).toBe("panel");
    expect(at("desk", 99, true)).toBe("line");
    expect(at("desk", 200, false, false)).toBe("line");
  });
});
