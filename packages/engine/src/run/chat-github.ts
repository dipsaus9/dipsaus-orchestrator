// The chat's live reads of GitHub (0025, section 1.3): `GithubReads` behind a 30-second cache, the
// chat's own limiter of 12 live reads a minute per office (apart from the engine's PR polls, which
// do not pass here), and a stop at 20 seconds. An error is one scrubbed line of a fixed set, never
// the text `gh` printed. Like `chat-tools.ts` this module imports from the code host only what
// `GithubReads` needs (an oxlint rule, proven in `test/lint-boundaries/`).

import type { Clock } from "@dipsaus-orchestrator/contract";

import { CodeHostError, type GithubReads } from "../platform/host";

/** How long a live read is kept for the same arguments (0025). */
export const GITHUB_CACHE_MS = 30_000;
/** The most live reads of one office in a minute (0025). */
export const GITHUB_LIVE_PER_MINUTE = 12;
/** How long one live read may run before it is `github: timed out` (0025). */
export const GITHUB_READ_TIMEOUT_MS = 20_000;
/** How long a tool call that reads GitHub may take: the read's stop and 5 seconds more (0025). */
export const GITHUB_CALL_TIMEOUT_MS = 25_000;
/** The window `GITHUB_LIVE_PER_MINUTE` counts over. */
const MINUTE_MS = 60_000;

/** A live read that failed, as the one line the chat shows. */
export class GithubFailure extends Error {
  constructor(
    /** The line, without the stored view's age: `github: unauthorized`. */
    readonly line: string,
  ) {
    super(line);
    this.name = "GithubFailure";
  }
}

/** Pure: the line of a failed read, one of a fixed set; the host's own text is never shown. */
export function failureLine(error: unknown): string {
  if (error instanceof GithubFailure) return error.line;
  if (error instanceof CodeHostError) {
    if (error.code === "unauthenticated") return "github: unauthorized";
    if (error.code === "timedOut") return "github: timed out";
    if (error.code === "missing" || error.code === "tooOld") return "github: gh is not available";
    if (/rate limit|HTTP 429|secondary rate/i.test(error.message)) {
      return `github: rate limited, retry in ${MINUTE_MS / 1000}s`;
    }
    if (/HTTP 40[13]/i.test(error.message)) return "github: unauthorized";
    if (/not found|could not resolve|HTTP 404/i.test(error.message)) return "github: not found";
  }
  return "github: the read failed";
}

/** The live reads of the chat's tools: `GithubReads` with the cache, the limiter and the stop. */
export class GithubLive {
  readonly #reads: GithubReads;
  readonly #clock: Clock;
  readonly #cache = new Map<string, { at: number; value: unknown }>();
  readonly #calls = new Map<string, number[]>();

  constructor(reads: GithubReads, clock: Clock) {
    this.#reads = reads;
    this.#clock = clock;
  }

  /**
   * The reads one tool call of `office` makes: the first live read of the call (one not answered
   * from the cache) counts once against `GITHUB_LIVE_PER_MINUTE`, so a tool that asks GitHub twice
   * for one answer takes one slot. Each method throws `GithubFailure`.
   */
  forCall(office: string): GithubReads {
    let charged = false;
    let refused: GithubFailure | null = null;
    // Called before a live read, never for a cached one: the first takes the call's one slot, and a
    // call the limiter refused stays refused, so its other reads make no call either.
    const admit = (): void => {
      if (refused !== null) throw refused;
      if (charged) return;
      try {
        this.#admit(office, this.#clock.now());
        charged = true;
      } catch (error) {
        refused = error as GithubFailure;
        throw error;
      }
    };
    const read = <T>(key: string, run: (reads: GithubReads) => Promise<T>): Promise<T> =>
      this.#read(office, key, admit, run);
    return {
      viewPr: (repo, number) => read(`viewPr ${repo} ${number}`, (g) => g.viewPr(repo, number)),
      prChecks: (repo, number) =>
        read(`prChecks ${repo} ${number}`, (g) => g.prChecks(repo, number)),
      failedJobLog: (repo, link) =>
        read(`failedJobLog ${repo} ${link}`, (g) => g.failedJobLog(repo, link)),
      listOpenPrs: (repo, prefix) =>
        read(`listOpenPrs ${repo} ${prefix}`, (g) => g.listOpenPrs(repo, prefix)),
    };
  }

  async #read<T>(
    office: string,
    key: string,
    admit: () => void,
    read: (reads: GithubReads) => Promise<T>,
  ): Promise<T> {
    const now = this.#clock.now();
    const cacheKey = `${office}\u0000${key}`;
    const cached = this.#cache.get(cacheKey);
    if (cached !== undefined && now - cached.at < GITHUB_CACHE_MS) return cached.value as T;
    admit();
    try {
      const value = await this.#within(read(this.#reads));
      this.#cache.set(cacheKey, { at: this.#clock.now(), value });
      return value;
    } catch (error) {
      throw new GithubFailure(failureLine(error));
    }
  }

  /** Counts one live read of `office` at `now`, or throws the rate limit with its wait. */
  #admit(office: string, now: number): void {
    const times = (this.#calls.get(office) ?? []).filter((at) => at > now - MINUTE_MS);
    this.#calls.set(office, times);
    if (times.length >= GITHUB_LIVE_PER_MINUTE) {
      const retry = Math.max(1, Math.ceil(((times[0] ?? now) + MINUTE_MS - now) / 1000));
      throw new GithubFailure(`github: rate limited, retry in ${retry}s`);
    }
    times.push(now);
  }

  /** The result of `work`, or a `timed out` failure once `GITHUB_READ_TIMEOUT_MS` passed. */
  #within<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = this.#clock.setTimeout(
        () => reject(new GithubFailure("github: timed out")),
        GITHUB_READ_TIMEOUT_MS,
      );
      work.then(
        (value) => {
          this.#clock.clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          this.#clock.clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }
}
