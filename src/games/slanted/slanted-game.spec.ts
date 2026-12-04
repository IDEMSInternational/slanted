import { GameSession } from '@studio/engine/game-session';
import { BACKSLASH, EMPTY, FORWARD } from './grid';
import { SlantedStroke } from './input';
import { findMistakes } from './mistakes';
import { decodeParams } from './params';
import { slantedGame as game } from './slanted-game';
import reference from './testing/reference-puzzles.json';

describe('Slanted rules', () => {
  // 2×2 with no clues: any loop-free filling solves it.
  const blank = () => game.newGame(decodeParams('2x2de'), 'i');

  it('is not solved while a closed loop exists', () => {
    const diamond = { kind: 'solve' as const, slashes: Int8Array.of(FORWARD, BACKSLASH, BACKSLASH, FORWARD) };
    expect(game.applyMove(blank(), diamond)!.completed).toBe(false);
    const open = { kind: 'solve' as const, slashes: Int8Array.of(BACKSLASH, BACKSLASH, BACKSLASH, FORWARD) };
    expect(game.applyMove(blank(), open)!.completed).toBe(true);
  });
});

describe('Slanted swipes', () => {
  const state = game.newGame(decodeParams('4x4de'), 'y');

  it('draws a backslash when swiping down-right across a square', () => {
    const stroke = new SlantedStroke(state, { x: 1.2, y: 1.2 });
    stroke.moveTo({ x: 1.8, y: 1.8 });
    expect(stroke.changes).toEqual([{ x: 1, y: 1, slash: BACKSLASH }]);
  });

  it('draws a forward slash when swiping up-right', () => {
    const stroke = new SlantedStroke(state, { x: 0.2, y: 0.8 });
    stroke.moveTo({ x: 0.8, y: 0.2 });
    expect(stroke.changes).toEqual([{ x: 0, y: 0, slash: FORWARD }]);
  });

  it('draws only in the square where the swipe starts, however far it goes', () => {
    const stroke = new SlantedStroke(state, { x: 0.1, y: 0.1 });
    for (const p of [
      { x: 0.6, y: 0.6 },
      { x: 1.1, y: 1.05 },
      { x: 1.9, y: 1.9 },
      { x: 2.4, y: 1.5 },
      { x: 3, y: 1 },
    ]) {
      stroke.moveTo(p);
    }
    expect(stroke.finish(state)).toEqual({ kind: 'set', changes: [{ x: 0, y: 0, slash: BACKSLASH }] });
  });

  it('ignores straight sideways drags, and removes a slash when it is tapped', () => {
    const sideways = new SlantedStroke(state, { x: 0.2, y: 0.5 });
    sideways.moveTo({ x: 1.8, y: 0.55 });
    expect(sideways.finish(state)).toBeNull();

    const drawn = game.applyMove(state, { kind: 'set', changes: [{ x: 2, y: 2, slash: FORWARD }] })!;
    const tap = new SlantedStroke(drawn, { x: 2.5, y: 2.4 });
    tap.moveTo({ x: 2.52, y: 2.43 });
    expect(tap.finish(drawn)).toEqual({ kind: 'set', changes: [{ x: 2, y: 2, slash: EMPTY }] });
    expect(new SlantedStroke(state, { x: 2.5, y: 2.4 }).finish(state)).toBeNull(); // empty square
  });

  it('ignores taps in the margin around the grid', () => {
    const { w, h } = state;
    const drawn = game.applyMove(state, {
      kind: 'set',
      changes: [
        { x: 0, y: 0, slash: FORWARD },
        { x: w - 1, y: h - 1, slash: BACKSLASH },
      ],
    })!;
    for (const at of [
      { x: 0.5, y: -0.2 }, // just above
      { x: -0.2, y: 0.5 }, // just left
      { x: w - 0.5, y: h + 0.2 }, // just below
      { x: w + 0.2, y: h - 0.5 }, // just right
    ]) {
      expect(new SlantedStroke(drawn, at).finish(drawn)).toBeNull();
    }
  });
});

describe('Slanted thinking mode', () => {
  const ref = reference.find((r) => r.params === '4x4de')!;
  const initial = () => game.newGame(decodeParams(ref.params), ref.description);
  const swipe = (state: ReturnType<typeof initial>, from: { x: number; y: number }, thinking: boolean) => {
    const stroke = new SlantedStroke(state, from, thinking);
    stroke.moveTo({ x: from.x + 0.6, y: from.y + 0.6 }); // down-right: a backslash
    return stroke.finish(state);
  };

  it('draws dotted lines that can be kept or discarded', () => {
    let state = game.applyMove(initial(), { kind: 'set', changes: [{ x: 0, y: 0, slash: FORWARD }] })!;
    state = game.applyMove(state, swipe(state, { x: 1.2, y: 1.2 }, true)!)!;
    expect(state.slashes[1 * 4 + 1]).toBe(BACKSLASH);
    expect(state.tentative[1 * 4 + 1]).toBe(1);

    const kept = game.applyMove(state, { kind: 'keep-thoughts' })!;
    expect(kept.tentative.includes(1)).toBe(false);
    expect(kept.slashes[1 * 4 + 1]).toBe(BACKSLASH);

    const discarded = game.applyMove(state, { kind: 'discard-thoughts' })!;
    expect(discarded.slashes[1 * 4 + 1]).toBe(EMPTY);
    expect(discarded.slashes[0]).toBe(FORWARD); // solid lines stay
    expect(game.applyMove(discarded, { kind: 'discard-thoughts' })).toBeNull(); // nothing to discard
  });

  it('protects solid lines while thinking', () => {
    const state = game.applyMove(initial(), { kind: 'set', changes: [{ x: 0, y: 0, slash: FORWARD }] })!;
    expect(swipe(state, { x: 0.2, y: 0.2 }, true)).toBeNull(); // can't redraw it
    expect(new SlantedStroke(state, { x: 0.5, y: 0.5 }, true).finish(state)).toBeNull(); // can't tap it away
    expect(new SlantedStroke(state, { x: 0.5, y: 0.5 }, false).finish(state)).not.toBeNull();
  });

  it('counts dotted lines towards the solution', () => {
    const solution = game.solve(initial(), ref.solution) as { kind: 'solve'; slashes: Int8Array };
    const changes = Array.from(solution.slashes, (slash, i) => ({
      x: i % 4,
      y: Math.floor(i / 4),
      slash: slash as -1 | 1,
      tentative: i % 2 === 0, // half of them dotted
    }));
    const state = game.applyMove(initial(), { kind: 'set', changes })!;
    expect(state.completed).toBe(true);
    expect(state.cheated).toBe(false);
  });
});

describe('Slanted sizes and difficulty', () => {
  it('offers 5×5 to 10×12 and Easy/Hard, and generates solvable puzzles', () => {
    expect(game.presets().map((p) => p.name)).toEqual(['5×5', '6×6', '7×7', '8×8', '10×10', '10×12']);
    expect(game.difficulties).toEqual(['Easy', 'Hard']);
    for (const text of ['4x4dh', '10x10dh', '15x15dh']) {
      const session = new GameSession(game, decodeParams(text));
      session.newGame(undefined, '42');
      expect(session.gameId).toBe(`${text}#42`);
      expect(session.solve()).toBe(true);
      expect(session.isCompleted).toBe(true);
    }
  }, 30000); // generation competes for the CPU with the other test files
});

const B = BACKSLASH;
const F = FORWARD;
const _ = EMPTY;

describe('Slanted mistakes', () => {
  it('marks only the lines that form a closed loop', () => {
    // 3×2 with no clues: a diamond in the left 2×2, plus a stray line.
    const state = game.newGame(decodeParams('3x2de'), 'l');
    const slashes = Int8Array.of(F, B, B, B, F, _);
    const { loopSquares } = findMistakes({ ...state, slashes });
    expect(Array.from(loopSquares)).toEqual([1, 1, 0, 1, 1, 0]);
  });

  it('marks no loop lines when there is no loop', () => {
    const state = game.newGame(decodeParams('3x2de'), 'l');
    const slashes = Int8Array.of(B, B, B, B, F, _);
    expect(findMistakes({ ...state, slashes }).loopSquares.every((s) => s === 0)).toBe(true);
  });

  it('marks numbers with too many lines, or that can no longer get enough', () => {
    // 2×2 squares, so a 3×3 grid of points: a 1 in the top-left corner, a 2 in the centre.
    const state = game.newGame(decodeParams('2x2de'), '1c2d');
    const W = 3;
    const centre = 1 * W + 1;
    const corner = 0;

    // Nothing drawn: both can still be satisfied.
    let bad = findMistakes({ ...state, slashes: Int8Array.of(_, _, _, _) }).badClues;
    expect([bad[corner], bad[centre]]).toEqual([0, 0]);

    // Three lines touch the centre 2: too many.
    bad = findMistakes({ ...state, slashes: Int8Array.of(B, F, F, _) }).badClues;
    expect(bad[centre]).toBe(1);

    // The corner 1's only square points away from it: it can never be reached.
    bad = findMistakes({ ...state, slashes: Int8Array.of(F, _, _, _) }).badClues;
    expect(bad[corner]).toBe(1);

    // Three squares point away from the centre 2, one left: it can't reach 2.
    bad = findMistakes({ ...state, slashes: Int8Array.of(F, B, B, _) }).badClues;
    expect(bad[centre]).toBe(1);
  });
});
