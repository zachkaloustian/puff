// Profile pictures: who can upload, see, replace and delete them. Run with `npm test`.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createTestDb } from './harness.mjs'

let t
before(async () => {
  t = await createTestDb()
})
after(() => t.close())

const tag = () => Math.random().toString(36).slice(2, 8)

/** Two crewmates (a, b) and someone in another crew (outsider). */
async function people() {
  const a = await t.signUp(`av_a_${tag()}`)
  const b = await t.signUp(`av_b_${tag()}`)
  const outsider = await t.signUp(`av_o_${tag()}`)
  const crew = (await t.one(a, `select public.create_crew('Pics ${tag()}') as id`)).id
  const code = (await t.one(a, `select invite_code from public.crews where id = $1`, [crew])).invite_code
  await t.as(b, `select public.join_crew($1)`, [code])
  await t.one(outsider, `select public.create_crew('Other ${tag()}') as id`)
  return { a, b, outsider, crew }
}

const upload = (uid, path) =>
  t.as(uid, `insert into storage.objects (bucket_id, name, metadata) values ('avatars', $1, '{"mimetype":"image/jpeg"}')`, [path])
const newPath = (uid, ext = 'jpg') => `${uid}/${crypto.randomUUID()}.${ext}`
const setAvatar = (uid, path) => t.one(uid, `select public.set_avatar($1) as old`, [path]).then((r) => r.old)
const visible = (uid, path) =>
  t.as(uid, `select 1 from storage.objects where bucket_id = 'avatars' and name = $1`, [path]).then((r) => r.rows.length === 1)

describe('profile pictures', () => {
  it('uploads to your own folder and sets it on your profile', async () => {
    const { a } = await people()
    const path = newPath(a)
    await upload(a, path)
    assert.equal(await setAvatar(a, path), null)
    assert.equal((await t.one(a, `select avatar_path from public.profiles where id = $1`, [a])).avatar_path, path)
  })

  it('refuses uploads into someone else’s folder or with odd names', async () => {
    const { a, b } = await people()
    assert.match(await t.errorOf(a, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [newPath(b)]), /row-level security/)
    assert.match(await t.errorOf(a, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${a}/me.gif`]), /row-level security/)
    assert.match(await t.errorOf(null, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [newPath(a)]), /row-level security|permission denied/)
  })

  it('only sets a picture that is yours and really uploaded', async () => {
    const { a, b } = await people()
    const bs = newPath(b)
    await upload(b, bs)
    assert.match(await t.errorOf(a, `select public.set_avatar($1)`, [bs]), /isn't yours/)
    assert.match(await t.errorOf(a, `select public.set_avatar($1)`, [newPath(a)]), /didn't finish/)
    assert.match(await t.errorOf(a, `update public.profiles set avatar_path = $1 where id = $2`, [bs, a]), /permission denied/)
  })

  it('crewmates can see it; people outside the crew and signed-out users can’t', async () => {
    const { a, b, outsider } = await people()
    const path = newPath(a)
    await upload(a, path)
    await setAvatar(a, path)
    assert.equal(await visible(a, path), true)
    assert.equal(await visible(b, path), true)
    assert.equal(await visible(outsider, path), false)
    assert.equal((await t.as(null, `select 1 from storage.objects where bucket_id = 'avatars'`).catch(() => ({ rows: [] }))).rows.length, 0)
  })

  it('stops being visible to someone once they leave the crew', async () => {
    const { a, b, crew } = await people()
    const path = newPath(a)
    await upload(a, path)
    await t.as(b, `select public.leave_crew($1)`, [crew])
    assert.equal(await visible(b, path), false)
  })

  it('replacing returns the old path, which can then be deleted; the current one can’t', async () => {
    const { a, b } = await people()
    const first = newPath(a)
    const second = newPath(a, 'png')
    await upload(a, first)
    await setAvatar(a, first)

    await t.as(a, `delete from storage.objects where bucket_id = 'avatars' and name = $1`, [first])
    assert.equal(await visible(a, first), true, 'the picture in use is protected')

    await upload(a, second)
    assert.equal(await setAvatar(a, second), first)
    await t.as(b, `delete from storage.objects where bucket_id = 'avatars' and name = $1`, [first])
    assert.equal(await visible(a, first), true, 'crewmates can’t delete it')
    await t.as(a, `delete from storage.objects where bucket_id = 'avatars' and name = $1`, [first])
    assert.equal(await visible(a, first), false)
  })

  it('removing the picture clears the profile and returns the old path', async () => {
    const { a } = await people()
    const path = newPath(a)
    await upload(a, path)
    await setAvatar(a, path)
    assert.equal(await setAvatar(a, null), path)
    assert.equal((await t.one(a, `select avatar_path from public.profiles where id = $1`, [a])).avatar_path, null)
  })

  it('shows up in crew stats and the challenge status view', async () => {
    const { admin, members, crew, challenge } = await t.liveChallenge({ memberCount: 1 })
    const path = newPath(members[0])
    await upload(members[0], path)
    await setAvatar(members[0], path)
    const stats = await t.as(admin, `select user_id, avatar_path from public.crew_member_stats($1)`, [crew])
    assert.equal(stats.rows.find((r) => r.user_id === members[0]).avatar_path, path)
    const view = await t.as(admin, `select avatar_path from public.challenge_participant_statuses where challenge_id = $1 and user_id = $2`, [challenge, members[0]])
    assert.equal(view.rows[0].avatar_path, path)
  })
})
