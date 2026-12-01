import { describe, expect, it } from "bun:test";

import { copyToClipboard, copyVerb } from "./clipboard";
import { osc52 } from "./colour";

const run = async (env: Record<string, string>, took: boolean) => {
  const piped: string[] = [];
  const written: string[] = [];
  const result = await copyToClipboard("hello", {
    env,
    pbcopy: async (text) => {
      piped.push(text);
      return took;
    },
    write: (data) => void written.push(data),
  });
  return { result, piped, written };
};

describe("copyToClipboard (DIPO-561)", () => {
  it("uses pbcopy in a local session", async () => {
    expect(await run({}, true)).toEqual({ result: "copied", piped: ["hello"], written: [] });
  });

  it("writes OSC 52 over ssh, never pbcopy", async () => {
    for (const env of [{ SSH_TTY: "/dev/ttys001" }, { SSH_CONNECTION: "1.2.3.4 1 5.6.7.8 22" }]) {
      expect(await run(env, true)).toEqual({
        result: "osc52",
        piped: [],
        written: [osc52("hello")],
      });
    }
  });

  it("falls back to OSC 52 when pbcopy did not take it, and says which", async () => {
    const out = await run({}, false);
    expect(out.result).toBe("osc52");
    expect(out.written).toEqual([osc52("hello")]);
    expect(copyVerb("osc52")).toBe("sent to the terminal (OSC 52)");
    expect(copyVerb("copied")).toBe("copied");
  });
});
