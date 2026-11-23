// Client-side time handling across daylight saving time. Runs in New York time
// (set below), where clocks fall back on 2026-11-01 and spring forward on 2027-03-14.
process.env.TZ = 'America/New_York'

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const { defaultChallengeWindow, formatCountdown, fromLocalInputValue, toLocalInputValue } = await import(
  '../src/lib/time.ts'
)

describe('time zone setup', () => {
  it('is really running in New York time', () => {
    assert.equal(new Date('2026-07-01T12:00:00Z').getTimezoneOffset(), 240) // EDT, UTC−4
    assert.equal(new Date('2026-12-01T12:00:00Z').getTimezoneOffset(), 300) // EST, UTC−5
  })
})

describe('deadline inputs (datetime-local ↔ stored instant)', () => {
  it('uses the right offset on each side of the fall-back switch', () => {
    assert.equal(fromLocalInputValue('2026-10-31T23:59'), '2026-11-01T03:59:00.000Z') // still EDT
    assert.equal(fromLocalInputValue('2026-11-01T23:59'), '2026-11-02T04:59:00.000Z') // EST
  })

  it('uses the right offset on each side of the spring-forward switch', () => {
    assert.equal(fromLocalInputValue('2027-03-13T23:59'), '2027-03-14T04:59:00.000Z') // EST
    assert.equal(fromLocalInputValue('2027-03-14T23:59'), '2027-03-15T03:59:00.000Z') // EDT
  })

  it('round-trips a stored deadline back to the same local wall time', () => {
    for (const iso of ['2026-11-02T04:59:00.000Z', '2027-03-15T03:59:00.000Z', '2026-07-04T16:00:00.000Z']) {
      assert.equal(fromLocalInputValue(toLocalInputValue(iso)), iso)
    }
  })

  it('rejects empty or invalid input', () => {
    assert.equal(fromLocalInputValue(''), null)
    assert.equal(fromLocalInputValue('not a date'), null)
  })
})

describe('default deadline: this Sunday 11:59 PM local', () => {
  it('lands on 11:59 PM EST when the week ends on the fall-back Sunday', () => {
    const { deadline } = defaultChallengeWindow(new Date('2026-10-29T14:00:00Z')) // Thu Oct 29
    assert.equal(deadline, '2026-11-02T04:59:00.000Z')
    assert.equal(toLocalInputValue(deadline), '2026-11-01T23:59')
  })

  it('lands on 11:59 PM EDT when the week ends on the spring-forward Sunday', () => {
    const { deadline } = defaultChallengeWindow(new Date('2027-03-11T14:00:00Z')) // Thu Mar 11
    assert.equal(deadline, '2027-03-15T03:59:00.000Z')
    assert.equal(toLocalInputValue(deadline), '2027-03-14T23:59')
  })

  it('rolls to next Sunday when less than a day is left', () => {
    const { deadline } = defaultChallengeWindow(new Date('2026-11-01T20:00:00Z')) // Sun 3 PM
    assert.equal(toLocalInputValue(deadline), '2026-11-08T23:59')
  })
})

describe('countdown', () => {
  it('counts real elapsed time, so a 25-hour DST day shows as 1d 1h', () => {
    const now = Date.parse('2026-10-31T23:59:00-04:00') // Sat 11:59 PM EDT
    assert.equal(formatCountdown('2026-11-02T04:59:00.000Z', now), '1d 1h') // Sun 11:59 PM EST
  })

  it('returns null once the deadline has passed', () => {
    assert.equal(formatCountdown('2026-11-02T04:59:00.000Z', Date.parse('2026-11-02T05:00:00Z')), null)
  })
})
