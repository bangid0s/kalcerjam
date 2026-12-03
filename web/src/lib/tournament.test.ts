// Run: npm test   (node --experimental-strip-types --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageOn, applyTiebreaks, bracketSizeFor, cutTiebreak, separateCrews, rankShowcase, showcaseDeduction, showcaseFinal, firstRound, fromPanel, ineligible, panelIssue, prelimPairs, propagate, rankPrelims, roundLabel, seedOrder,
  smokeApply, smokeBattle, smokeLeaders, smokeStart, tally, type Pairing, type Smoke,
} from "./tournament.ts";

test("seed order: 1 vs 16, 8 vs 9 … and top seeds meet as late as possible", () => {
  assert.deepEqual(seedOrder(16), [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]); // semis: 1 v 4, 2 v 3
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
});

test("bracket size and round labels", () => {
  assert.equal(bracketSizeFor(31), 16);
  assert.equal(bracketSizeFor(11), 16);
  assert.equal(bracketSizeFor(5), 8);
  assert.equal(bracketSizeFor(2), 2);
  assert.deepEqual([1, 2, 3, 4].map((r) => roundLabel(16, r)), ["Top 16", "Top 8", "Semi", "Final"]);
});

test("prelim pairs cover everyone once, odd count ends in a 3-way heat", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7];
  const pairs = prelimPairs(ids, () => 0.42);
  assert.equal(pairs.length, 3);
  assert.deepEqual(pairs.flatMap((p) => [p.a, p.b, p.c]).filter((x) => x !== null).sort(), ids);
  assert.equal(pairs.filter((p) => p.b === null).length, 0);
  assert.deepEqual(pairs.map((p) => p.c !== null), [false, false, true]);
});

test("prelim pairs: even count has only heats of two, 3 dancers is one 3-way heat, 1 is solo", () => {
  assert.ok(prelimPairs([1, 2, 3, 4, 5, 6]).every((p) => p.b !== null && p.c === null));
  const three = prelimPairs([1, 2, 3]);
  assert.equal(three.length, 1);
  assert.deepEqual([three[0].a, three[0].b, three[0].c].sort(), [1, 2, 3]);
  assert.deepEqual(prelimPairs([9]), [{ a: 9, b: null, c: null }]);
});

test("prelim ranking: totals, tie-break on soul, flags real ties", () => {
  const s = (entry_id: number, judge_id: string, mind: number, body: number, soul: number) => ({ entry_id, judge_id, mind, body, soul });
  const ranked = rankPrelims([1, 2, 3, 4], [
    s(1, "j1", 8, 8, 8), s(1, "j2", 8, 8, 8),   // 48, soul 16
    s(2, "j1", 9, 9, 6), s(2, "j2", 9, 9, 6),   // 48, soul 12
    s(3, "j1", 5, 5, 5), s(3, "j2", 5, 5, 5),   // 30
    s(4, "j1", 5, 5, 5), s(4, "j2", 5, 5, 5),   // 30 (true tie with 3)
  ]);
  assert.deepEqual(ranked.map((r) => r.entry), [1, 2, 3, 4]);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3, 3]);
  assert.deepEqual(ranked.map((r) => r.tied), [false, false, true, true]);
  assert.equal(ranked[0].judges, 2);
});

test("first round with byes: top seeds walk through", () => {
  const r1 = firstRound([10, 20, 30, 40, 50, 60], 8); // 6 dancers in an 8 bracket
  assert.deepEqual(r1[0], { round: 1, slot: 0, a: 10, b: null, winner: 10 }); // 1 vs (8) bye
  assert.deepEqual(r1[2], { round: 1, slot: 2, a: 20, b: null, winner: 20 }); // 2 vs (7) bye
  assert.deepEqual(r1[1], { round: 1, slot: 1, a: 40, b: 50, winner: null }); // 4 vs 5
  assert.deepEqual(r1[3], { round: 1, slot: 3, a: 30, b: 60, winner: null }); // 3 vs 6
});

test("propagate fills later rounds and resets a result when an earlier one changes", () => {
  let b: Pairing[] = firstRound([1, 2, 3, 4], 4);
  b[0].winner = 1;
  b = propagate(4, b);
  assert.deepEqual(b.find((x) => x.round === 2), { round: 2, slot: 0, a: 1, b: null, winner: null });
  b[1].winner = 3;
  b = propagate(4, b);
  const final = b.find((x) => x.round === 2)!;
  assert.deepEqual([final.a, final.b], [1, 3]);
  final.winner = 3;
  b[0].winner = 4; // correction in the semi
  b = propagate(4, b);
  assert.deepEqual(b.find((x) => x.round === 2), { round: 2, slot: 0, a: 4, b: 3, winner: null });
});

test("full 16 bracket plays down to one champion", () => {
  let b = firstRound(Array.from({ length: 16 }, (_, i) => i + 1), 16);
  for (let r = 1; r <= 4; r++) {
    b = b.map((x) => (x.round === r ? { ...x, winner: Math.min(x.a!, x.b!) } : x));
    b = propagate(16, b);
  }
  assert.equal(b.length, 15);
  assert.equal(b.find((x) => x.round === 4)!.winner, 1);
});

test("vote tally: majority wins, split asks for extra round", () => {
  assert.equal(tally(["a", "a"], 3).result, "a");
  assert.equal(tally(["a"], 3).result, "waiting");
  assert.equal(tally(["a", "b", "tie"], 3).result, "split");
  assert.equal(tally(["a", "b"], 2).result, "split");
  assert.equal(tally(["b", "b", "a", "a"], 4).result, "split");
  assert.equal(tally(["b", "b", "b", "a"], 4).result, "b");
});

test("7 to Smoke: winner stays, loser to the back, first to target wins", () => {
  let s: Smoke = smokeStart([1, 2, 3, 4]);
  assert.deepEqual(smokeBattle(s), { a: 1, b: 2 });
  s = smokeApply(s, 2, 3);
  assert.deepEqual([s.onFloor, s.queue], [2, [3, 4, 1]]);
  assert.equal(s.points["2"], 1);
  s = smokeApply(s, 2, 3);
  s = smokeApply(s, 2, 3);
  assert.equal(s.champion, 2);
  assert.equal(smokeBattle(s), null);
  assert.throws(() => smokeApply(smokeStart([1, 2, 3]), 3));
});

test("7 to Smoke: time-out leaders", () => {
  let s = smokeStart([1, 2, 3]);
  s = smokeApply(s, 1);
  s = smokeApply(s, 3);
  assert.deepEqual(smokeLeaders(s).sort(), [1, 3]);
  s = smokeApply(s, 3);
  assert.deepEqual(smokeLeaders(s), [3]);
});

test("eligibility mirrors the database rules", () => {
  const ref = "2027-07-26";
  assert.equal(ageOn("2015-07-27", ref), 11);
  assert.equal(ageOn("2015-07-26", ref), 12);
  assert.equal(ineligible("u12", { birth_date: "2016-01-01", gender: "m", guardian_name: "" }, ref), "guardian");
  assert.equal(ineligible("u12", { birth_date: "2016-01-01", gender: "m", guardian_name: "Ibu" }, ref), null);
  assert.equal(ineligible("o35", { birth_date: "1992-07-27", gender: "m", guardian_name: "" }, ref), "age");
  assert.equal(ineligible("o35", { birth_date: "1992-07-26", gender: "m", guardian_name: "" }, ref), null);
  assert.equal(ineligible("bgirl", { birth_date: "2000-01-01", gender: "m", guardian_name: "" }, ref), "gender");
  assert.equal(ineligible("open", { birth_date: null, gender: null, guardian_name: "" }, ref), "profile");
});

test("panels: only the current panel's scores and votes count", () => {
  const scores = [
    { entry_id: 1, judge_id: "ana", mind: 9, body: 9, soul: 9 },
    { entry_id: 1, judge_id: "old", mind: 1, body: 1, soul: 1 },
    { entry_id: 2, judge_id: "ana", mind: 8, body: 8, soul: 8 },
    { entry_id: 2, judge_id: "old", mind: 10, body: 10, soul: 10 },
  ];
  const ranked = rankPrelims([1, 2], fromPanel(scores, ["ana"]));
  assert.deepEqual(ranked.map((r) => [r.entry, r.total, r.judges]), [[1, 27, 1], [2, 24, 1]]);

  // 3 of 5 judges sit on this panel: a 2–1 vote decides it instead of waiting for 5 votes.
  const votes = [{ judge_id: "a", pick: "a" as const }, { judge_id: "b", pick: "a" as const }, { judge_id: "c", pick: "b" as const }];
  assert.equal(tally(fromPanel(votes, ["a", "b", "c"]).map((v) => v.pick), 3).result, "a");
  assert.equal(tally(votes.map((v) => v.pick), 5).result, "waiting");
});

test("panels: empty and even panels are flagged", () => {
  assert.equal(panelIssue(0), "empty");
  assert.equal(panelIssue(2), "even");
  assert.equal(panelIssue(3), null);
});

const sheet = (entry_id: number, judge_id: string, c: [number, number, number, number, number], d: Partial<{ props: number; over_seconds: number; bad_words: number; crashes: number }> = {}) => ({
  entry_id, judge_id, performance: c[0], technique: c[1], choreography: c[2], creativity: c[3], presentation: c[4],
  props: 0, over_seconds: 0, bad_words: 0, crashes: 0, ...d,
});

test("showcase: deductions follow the FDBI form", () => {
  assert.equal(showcaseDeduction({ props: 2, over_seconds: 0, bad_words: 0, crashes: 0 }), 2);
  assert.equal(showcaseDeduction({ props: 9, over_seconds: 0, bad_words: 0, crashes: 0 }), 5); // props capped at -5
  assert.equal(showcaseDeduction({ props: 0, over_seconds: 4, bad_words: 1, crashes: 1 }), 3);
  assert.equal(showcaseFinal(sheet(1, "a", [18, 17, 16, 15, 14], { over_seconds: 3 })), 78.5);
  assert.equal(showcaseFinal(sheet(1, "a", [1, 1, 1, 1, 1], { props: 5, crashes: 10 })), 0); // never below 0
});

test("showcase: average of the panel's finals, ties on Performance then Choreography", () => {
  const ranked = rankShowcase([1, 2, 3, 4], [
    sheet(1, "a", [18, 18, 18, 18, 18]), sheet(1, "b", [16, 16, 16, 16, 16]),               // 90, 80 → 85
    sheet(2, "a", [20, 16, 17, 16, 16]), sheet(2, "b", [18, 16, 17, 17, 17], { crashes: 2 }), // 85, 84 → 84.5
    sheet(3, "a", [16, 18, 17, 17, 17]), sheet(3, "b", [16, 18, 17, 17, 17], { over_seconds: 1 }), // 85, 84.5 → 84.75
  ]);
  assert.deepEqual(ranked.map((r) => [r.entry, r.final, r.rank]), [[1, 85, 1], [3, 84.75, 2], [2, 84.5, 3], [4, 0, 4]]);
  assert.equal(ranked[3].judges, 0);

  const tie = rankShowcase([1, 2], [sheet(1, "a", [15, 20, 15, 15, 15]), sheet(2, "a", [20, 15, 15, 15, 15])]);
  assert.deepEqual(tie.map((r) => r.entry), [2, 1]); // same 80, crew 2 wins on Performance
  const level = rankShowcase([1, 2], [sheet(1, "a", [16, 16, 16, 16, 16]), sheet(2, "a", [16, 16, 16, 16, 16])]);
  assert.deepEqual(level.map((r) => [r.rank, r.tied]), [[1, true], [1, true]]);
});

test("tie-breaks: the winner ranks above the dancer they beat, the cut tie is settled", () => {
  const s = (entry: number, judge: string, n: number) => ({ entry_id: entry, judge_id: judge, mind: n, body: n, soul: n });
  // 1 is clear first; 2 and 3 are level on everything; 4 is last.
  const ranked = rankPrelims([1, 2, 3, 4], [s(1, "j", 9), s(2, "j", 7), s(3, "j", 7), s(4, "j", 5)]);
  assert.deepEqual(ranked.map((r) => [r.entry, r.rank, r.tied]), [[1, 1, false], [2, 2, true], [3, 2, true], [4, 4, false]]);
  assert.deepEqual(cutTiebreak(ranked, 2), [2, 3]);
  assert.equal(cutTiebreak(ranked, 3), null);
  const after = applyTiebreaks(ranked, [{ winner: 3, loser: 2 }]);
  assert.deepEqual(after.map((r) => [r.entry, r.rank, r.tied]), [[1, 1, false], [3, 2, false], [2, 3, false], [4, 4, false]]);
  assert.equal(cutTiebreak(after, 2), null);
  // A result between dancers who aren't level changes nothing.
  assert.deepEqual(applyTiebreaks(ranked, [{ winner: 4, loser: 1 }]).map((r) => r.entry), [1, 2, 3, 4]);
});

test("tie-breaks: a three-way tie needs more than one battle", () => {
  const s = (entry: number, n: number) => ({ entry_id: entry, judge_id: "j", mind: n, body: n, soul: n });
  const ranked = rankPrelims([1, 2, 3], [s(1, 7), s(2, 7), s(3, 7)]);
  const once = applyTiebreaks(ranked, [{ winner: 3, loser: 2 }]);
  assert.deepEqual(once.map((r) => [r.entry, r.rank, r.tied]), [[3, 1, false], [1, 2, true], [2, 2, true]]);
  assert.deepEqual(cutTiebreak(once, 2), [1, 2]);
});

test("crews: crewmates don't meet in round 1, top seeds don't move", () => {
  const crew: Record<number, string> = { 1: "Jogja Rockers", 2: "B", 3: "C", 4: "D", 5: "E", 6: "F", 7: "G", 8: "jogja rockers " };
  const seeded = [1, 2, 3, 4, 5, 6, 7, 8]; // seed n = entry n
  const { order, swaps } = separateCrews(seeded, 8, (id) => crew[id]);
  const pairs = firstRound(order, 8).map((p) => [p.a, p.b]);
  for (const [a, b] of pairs) assert.notEqual(crew[a!].trim().toLowerCase(), crew[b!].trim().toLowerCase());
  assert.deepEqual(order.slice(0, 4), [1, 2, 3, 4]);
  assert.equal(swaps.length, 1);
  assert.deepEqual([...order].sort(), seeded);
});

test("crews: no crew, no clash, byes untouched", () => {
  const { order, swaps } = separateCrews([1, 2, 3, 4, 5], 8, (id) => (id === 1 || id === 2 ? "" : "X"));
  // 3, 4 and 5 share a crew; seeds 6–8 are byes and must stay empty.
  assert.equal(order.length, 5);
  const pairs = firstRound(order, 8);
  assert.equal(pairs.filter((p) => p.a && p.b).length, 1); // only 4 vs 5 battle; 1–3 get byes
  assert.ok(swaps.length <= 1);
});
