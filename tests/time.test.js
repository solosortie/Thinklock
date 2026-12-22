import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDue,
  describeDays,
  formatDuration,
  formatStopwatch,
  nextOccurrence,
  parseDuration,
  schedule,
} from '../src/lib/time.js';

// Tuesday 22 December 2026, 13:00 local time
const TUE = new Date(2026, 11, 22, 13, 0).getTime();
const at = (day, h, m) => new Date(2026, 11, day, h, m).getTime();

test('one-time alarm picks today if still ahead, otherwise tomorrow', () => {
  assert.equal(nextOccurrence('14:00', [], TUE), at(22, 14, 0));
  assert.equal(nextOccurrence('06:30', [], TUE), at(23, 6, 30));
  assert.equal(nextOccurrence('13:00', [], TUE), at(23, 13, 0));
});

test('repeat days are respected', () => {
  assert.equal(nextOccurrence('06:30', [0, 2, 4], TUE), at(23, 6, 30)); // Wednesday
  assert.equal(nextOccurrence('09:00', [5, 6], TUE), at(26, 9, 0)); // Saturday
  assert.equal(nextOccurrence('10:00', [1], TUE), at(29, 10, 0)); // next Tuesday
});

test('a due one-time alarm rings once and switches off', () => {
  const alarm = schedule({ id: 1, time: '14:00', days: [], enabled: true }, TUE);
  const { due, alarms } = collectDue([alarm], at(22, 14, 0) + 200);
  assert.equal(due.length, 1);
  assert.equal(alarms[0].enabled, false);
  assert.equal(collectDue(alarms, at(22, 14, 0) + 500).due.length, 0);
});

test('a repeating alarm moves to its next day', () => {
  const alarm = schedule({ id: 1, time: '06:30', days: [0, 2, 4], enabled: true }, TUE);
  const { due, alarms } = collectDue([alarm], at(23, 6, 30) + 90_000);
  assert.equal(due.length, 1, 'a late tick still rings');
  assert.equal(alarms[0].nextAt, at(25, 6, 30));
});

test('an alarm slept through by hours is reported as missed', () => {
  const alarm = schedule({ id: 1, time: '06:30', days: [], enabled: true }, TUE);
  const result = collectDue([alarm], at(23, 9, 0));
  assert.equal(result.due.length, 0);
  assert.equal(result.missed.length, 1);
});

test('nothing due returns the same array', () => {
  const list = [schedule({ id: 1, time: '14:00', days: [], enabled: true }, TUE)];
  assert.equal(collectDue(list, TUE).alarms, list);
});

test('formatting and parsing', () => {
  assert.equal(describeDays([0, 1, 2, 3, 4]), 'Weekdays');
  assert.equal(formatDuration(59_001), '01:00');
  assert.equal(formatDuration(3_600_000), '1:00:00');
  assert.equal(formatStopwatch(61_239), '01:01.23');
  assert.equal(parseDuration('90'), 90);
  assert.equal(parseDuration('5m'), 300);
  assert.equal(parseDuration('1:30'), 90);
  assert.equal(parseDuration('1h30m'), 5400);
  assert.equal(parseDuration('soon'), null);
});
