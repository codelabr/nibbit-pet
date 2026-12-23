import assert from 'node:assert/strict'
import test from 'node:test'
import { type Job, jobsOf, Queue, type Snapshot } from './queue.ts'

const away: Snapshot = {
  pond: {
    pendingTet: 2028,
    guests: [{ id: 9, kind: 'fish', seen: false }],
  },
  today: '2028-01-27',
  rewind: { year: 2027, from: '2027-03-01', to: '2028-01-27' },
  recede: 2027,
  heronBack: 2,
  newGuests: [9],
}

test('after a month away: every job, in the fixed order', () => {
  assert.deepEqual(
    jobsOf(away).map((j) => j.kind),
    ['rewind', 'recede', 'say', 'envelope', 'heron', 'guests'],
  )
  const quiet: Snapshot = { pond: { pendingTet: null, guests: [] }, today: '2027-06-01', newGuests: [] }
  assert.deepEqual(jobsOf(quiet), [])
  assert.deepEqual(jobsOf({ ...quiet, pond: { ...quiet.pond, pendingTet: 2028 } }).map((j) => j.kind), ['envelope'])
})

test('one at a time: the next starts on done, and Esc skips only the running one', () => {
  const ran: string[] = []
  const dones: (() => void)[] = []
  const cancelled: string[] = []
  const q = new Queue(jobsOf(away), (job: Job, done) => {
    ran.push(job.kind)
    dones.push(done)
    return () => cancelled.push(job.kind)
  })
  q.start()
  q.start()
  assert.deepEqual(ran, ['rewind'], 'starting twice runs nothing twice')
  assert.ok(q.skip())
  assert.deepEqual(cancelled, ['rewind'])
  assert.deepEqual(ran, ['rewind', 'recede'])
  // The skipped rewind finishing late starts nothing.
  dones[0]()
  assert.deepEqual(ran, ['rewind', 'recede'])
  dones[1]()
  assert.equal(q.current?.kind, 'say')
  for (let i = 2; i < 6; i += 1) dones[i]()
  assert.ok(q.finished)
  assert.equal(q.skip(), false)
})

test('a job that is over at once does not stall the queue', () => {
  const ran: string[] = []
  const q = new Queue(jobsOf(away), (job, done) => {
    ran.push(job.kind)
    done()
  })
  q.start()
  assert.equal(ran.length, 6)
  assert.ok(q.finished)
})
