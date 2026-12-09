'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');

function set(date, day, exercise, setNumber, weight, reps) {
  return { date, workoutDay: day, exercise, setNumber: String(setNumber), weight, reps,
    sessionId: date + '-090000' };
}

const TODAY = '2026-12-09';
const NOW = TODAY + '-090000';

test('Last time: an exercise picked back up after weeks off shows its own last session', () => {
  const rows = [
    set('2026-10-01', 'Arms', 'Hammer Curls', 1, 40, 10),
    set('2026-10-01', 'Arms', 'Hammer Curls', 2, 40, 9),
    // Five weeks of Arms days without Hammer Curls
    set('2026-10-08', 'Arms', 'BB Curl', 1, 100, 8),
    set('2026-11-05', 'Arms', 'BB Curl', 1, 100, 8),
    set('2026-12-02', 'Arms', 'BB Curl', 1, 105, 6)
  ];
  const last = core.lastSessionSets(rows, 'Hammer Curls', NOW, TODAY);
  assert.deepEqual(last.map(s => [s.weight, s.reps]), [[40, 10], [40, 9]]);
});

test('Repeat note counts the last N times the exercise was done, ignoring gaps between them', () => {
  const rows = [
    set('2026-08-01', 'Chest', 'Tricep Pushdown', 1, 60, 10),
    set('2026-09-15', 'Chest', 'Tricep Pushdown', 1, 70, 10),
    set('2026-10-30', 'Arms', 'Tricep Pushdown', 1, 70, 10),  // logged under another day
    set('2026-12-01', 'Chest', 'Tricep Pushdown', 1, 70, 10),
    set('2026-12-01', 'Chest', 'Tricep Pushdown', 2, 65, 10)
  ];
  assert.deepEqual(core.exerciseRepeatStreak(rows, 'Tricep Pushdown', NOW, TODAY),
    { weight: 70, reps: 10, count: 3 });
});

test('Repeat note stops at the first time the top set was different', () => {
  const rows = [
    set('2026-09-01', 'Back', 'BB Row', 1, 255, 5),
    set('2026-09-08', 'Back', 'BB Row', 1, 255, 5),
    set('2026-09-15', 'Back', 'BB Row', 1, 245, 5),
    set('2026-10-20', 'Back', 'BB Row', 1, 255, 5),
    set('2026-12-01', 'Back', 'BB Row', 1, 255, 5)
  ];
  // Old code counted all four 255x5 sessions; only the last two were in a row.
  assert.equal(core.exerciseRepeatStreak(rows, 'BB Row', NOW, TODAY).count, 2);
});

test('Repeat note is empty after one time, or when the last two differ', () => {
  assert.equal(core.exerciseRepeatStreak([set('2026-12-01', 'Back', 'BB Row', 1, 255, 5)], 'BB Row', NOW, TODAY), null);
  assert.equal(core.exerciseRepeatStreak([
    set('2026-11-01', 'Back', 'BB Row', 1, 245, 5),
    set('2026-12-01', 'Back', 'BB Row', 1, 255, 5)
  ], 'BB Row', NOW, TODAY), null);
});

test('Repeat note ignores the session being logged now', () => {
  const rows = [
    set('2026-11-01', 'Back', 'BB Row', 1, 255, 5),
    set('2026-12-01', 'Back', 'BB Row', 1, 255, 5),
    set(TODAY, 'Back', 'BB Row', 1, 265, 5)
  ];
  assert.equal(core.exerciseRepeatStreak(rows, 'BB Row', NOW, TODAY).count, 2);
});

test('Records page lists every exercise of every day, including shared and not-yet-recorded ones', () => {
  const days = [
    { name: 'Chest', exercises: [{ name: 'BB Flat Bench' }, { name: 'Tricep Pushdown' }] },
    { name: 'Arms', exercises: [{ name: 'BB Curl' }, { name: 'Tricep Pushdown' }, { name: 'Hammer Curls' }] },
    { name: 'Shoulders', exercises: [{ name: 'Lateral Raise SuperSet' }] }
  ];
  const recs = [
    { exercise: 'BB Flat Bench', repCount: 5, weight: 225 },
    { exercise: 'Tricep Pushdown', repCount: 10, weight: 70 },
    { exercise: 'BB Curl', repCount: 8, weight: 100 },
    { exercise: 'Lateral Raise SuperSet (A)', repCount: 7, weight: 22 },
    { exercise: 'Lateral Raise SuperSet (B)', repCount: 7, weight: 17 },
    { exercise: 'Old Name', repCount: 5, weight: 50 }
  ];
  const groups = core.groupRecordsByDay(days, recs);
  const shape = groups.map(g => [g.day, g.cards.map(c => c.name + ':' + c.recs.length)]);
  assert.deepEqual(shape, [
    ['Chest', ['BB Flat Bench:1', 'Tricep Pushdown:1']],
    ['Arms', ['BB Curl:1', 'Tricep Pushdown:1', 'Hammer Curls:0']],
    ['Shoulders', ['Lateral Raise SuperSet (A):1', 'Lateral Raise SuperSet (B):1']],
    ['Other', ['Old Name:1']]
  ]);
  assert.equal(groups[3].other, true);
  assert.equal(groups[1].cards[2].exercise, 'Hammer Curls');
});
