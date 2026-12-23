// node --test src/pet/poses.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bend, len, LIMITS, POSE_NAMES, POSES, PoseSpring, sub, type V3 } from './poses.ts'

const finite = (v: V3) => v.every(Number.isFinite)

test('every pose has every joint of every limb', () => {
  for (const name of POSE_NAMES) {
    const p = POSES[name]
    assert.equal(p.arms.length, 2, name)
    assert.equal(p.legs.length, 2, name)
    for (const a of p.arms)
      for (const k of ['shoulder', 'elbow', 'wrist', 'hand', 'palm'] as const)
        assert.ok(finite(a[k]), `${name} arm ${k}`)
    for (const l of p.legs) {
      for (const k of ['hip', 'knee', 'ankle', 'ball', 'toe'] as const)
        assert.ok(finite(l[k]), `${name} leg ${k}`)
      assert.ok(l.spread >= 0 && l.spread <= 1, `${name} spread`)
      assert.ok(l.thigh > 0.08 && l.thigh < 0.25, `${name} thigh`)
    }
  }
})

test('every joint bends within what a frog can do', () => {
  for (const name of POSE_NAMES) {
    for (const a of POSES[name].arms) {
      assert.ok(bend(a.shoulder, a.elbow, a.wrist) <= LIMITS.elbow, `${name} elbow`)
      const w2: V3 = [a.wrist[0] + a.hand[0], a.wrist[1] + a.hand[1], a.wrist[2] + a.hand[2]]
      assert.ok(bend(a.elbow, a.wrist, w2) <= LIMITS.wrist, `${name} wrist ${bend(a.elbow, a.wrist, w2)}`)
    }
    for (const l of POSES[name].legs) {
      assert.ok(bend(l.hip, l.knee, l.ankle) <= LIMITS.knee, `${name} knee`)
      assert.ok(bend(l.knee, l.ankle, l.ball) <= LIMITS.ankle, `${name} ankle`)
    }
  }
})

test('no segment collapses to nothing or runs away', () => {
  for (const name of POSE_NAMES) {
    for (const a of POSES[name].arms) {
      for (const [p, q] of [[a.shoulder, a.elbow], [a.elbow, a.wrist]] as const) {
        const d = len(sub(q, p))
        assert.ok(d > 0.1 && d < 0.5, `${name} arm segment ${d}`)
      }
      assert.ok(len(a.hand) > 0.5 && len(a.palm) > 0.5, `${name} hand directions`)
    }
    for (const l of POSES[name].legs) {
      for (const [p, q] of [[l.hip, l.knee], [l.knee, l.ankle], [l.ankle, l.ball]] as const) {
        const d = len(sub(q, p))
        // A sitting thigh is folded nearly flat into the haunch, so legs go shorter.
        assert.ok(d > 0.05 && d < 0.5, `${name} leg segment ${d}`)
      }
    }
  }
})

test('left and right are mirror images unless the pose says otherwise', () => {
  for (const name of ['sit', 'stretch', 'cheer', 'dangle', 'leap'] as const) {
    const [l, r] = POSES[name].arms
    assert.deepEqual([...r.wrist], [-l.wrist[0], l.wrist[1], l.wrist[2]], name)
    assert.ok(l.shoulder[0] > 0, `${name}: the left arm is on the left`)
  }
})

test('a sitting frog is on the ground, and nothing is under it', () => {
  for (const name of ['sit', 'stretch', 'cheer', 'land'] as const) {
    for (const l of POSES[name].legs) {
      for (const p of [l.hip, l.knee, l.ankle, l.ball]) assert.ok(p[1] >= 0.02, `${name} ${p}`)
    }
  }
  const [a] = POSES.sit.arms
  assert.ok(Math.abs(a.wrist[1] - 0.075) < 0.01, 'the hand rests on the ground')
})

test('the springs arrive, and do not overshoot into nonsense', () => {
  const s = new PoseSpring('sit')
  s.set('stretch')
  for (let i = 0; i < 120; i += 1) s.step(1 / 60)
  const target = POSES.stretch.arms[0].wrist
  assert.ok(len(sub(s.now.arms[0].wrist, target)) < 0.01, 'arrived within two seconds')
  s.set('sit')
  let peak = 0
  for (let i = 0; i < 300; i += 1) {
    s.step(1 / 60)
    for (const v of s.now.arms[0].wrist) peak = Math.max(peak, Math.abs(v))
  }
  assert.ok(peak < 2, 'stays near the frog')
})

test('seen from behind, the haunches stand out of the back and the feet show past them', () => {
  for (const name of ['backSit', 'backCrouch', 'carryPole'] as const) {
    for (const l of POSES[name].legs) {
      // Nearer the viewer than the torso is there, so its ring of ink is whole.
      assert.ok(l.hip[2] < -0.35, `${name}: haunch at ${l.hip[2]}`)
      assert.ok(Math.abs(l.ball[0]) > Math.abs(l.hip[0]) + 0.15, `${name}: foot tucked away`)
    }
  }
  for (const l of POSES.backLeap.legs) {
    assert.ok(l.ball[1] < -0.3, 'the feet hang below the body')
    assert.ok(l.sole && l.sole[2] < -0.9, 'soles towards you')
  }
})
