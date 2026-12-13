// Saves a wayhacks27 registration to the Neon Postgres database connected in Vercel.
// Vercel's Neon integration sets DATABASE_URL; the table is created on first use.
import { neon } from '@neondatabase/serverless';

const GRADES = ['9', '10', '11', '12'];
const EXPERIENCE = ['none', 'some', 'lots'];
const TEAM = ['solo', 'team', 'unsure'];
const SHIRTS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let ready = null;   // one table check per warm instance
function ensureTable(sql) {
  ready ??= (async () => {
    await sql`create table if not exists registrations (
      id bigint generated always as identity primary key,
      created_at timestamptz not null default now(),
      first_name text not null,
      last_name text not null,
      email text not null,
      grade smallint not null check (grade between 9 and 12),
      guardian_name text not null,
      guardian_email text not null,
      guardian_phone text,
      experience text not null,
      team text not null,
      teammates text,
      shirt text not null,
      dietary text,
      guardian_knows boolean not null
    )`;
    await sql`create unique index if not exists registrations_email_key on registrations (lower(email))`;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Returns { data } or { errors: { field: message } }.
export function validate(body) {
  const d = {
    first_name: text(body.first_name, 80),
    last_name: text(body.last_name, 80),
    email: text(body.email, 200).toLowerCase(),
    grade: text(body.grade, 2),
    guardian_name: text(body.guardian_name, 160),
    guardian_email: text(body.guardian_email, 200).toLowerCase(),
    guardian_phone: text(body.guardian_phone, 40),
    experience: text(body.experience, 10),
    team: text(body.team, 10),
    teammates: text(body.teammates, 500),
    shirt: text(body.shirt, 4),
    dietary: text(body.dietary, 300),
    guardian_knows: body.guardian_knows === true || body.guardian_knows === 'yes',
  };
  const errors = {};
  if (!d.first_name) errors.first_name = 'Enter your first name.';
  if (!d.last_name) errors.last_name = 'Enter your last name.';
  if (!EMAIL.test(d.email)) errors.email = 'Enter an email address you check, like name@gmail.com.';
  if (!GRADES.includes(d.grade)) errors.grade = 'Choose your grade.';
  if (!d.guardian_name) errors.guardian_name = "Enter your parent or guardian's name.";
  if (!EMAIL.test(d.guardian_email)) errors.guardian_email = "Enter your parent or guardian's email address.";
  else if (d.guardian_email === d.email) errors.guardian_email = 'Use a different email from your own.';
  if (!EXPERIENCE.includes(d.experience)) errors.experience = 'Choose how much you have coded.';
  if (!TEAM.includes(d.team)) errors.team = 'Choose solo, a team, or not sure yet.';
  if (!SHIRTS.includes(d.shirt)) errors.shirt = 'Choose a T-shirt size.';
  if (!d.guardian_knows) errors.guardian_knows = 'Check this once your parent or guardian knows.';
  if (d.team !== 'team') d.teammates = '';
  return Object.keys(errors).length ? { errors } : { data: d };
}

const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return reply(400, { error: 'bad_request' }); }
  if (!body || typeof body !== 'object') return reply(400, { error: 'bad_request' });
  if (body.website) return reply(200, { ok: true });          // hidden field only bots fill in

  const { data, errors } = validate(body);
  if (errors) return reply(422, { error: 'invalid', fields: errors });

  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return reply(503, { error: 'not_configured' });

  try {
    const sql = neon(url);
    await ensureTable(sql);
    const rows = await sql`
      insert into registrations
        (first_name, last_name, email, grade, guardian_name, guardian_email, guardian_phone,
         experience, team, teammates, shirt, dietary, guardian_knows)
      values
        (${data.first_name}, ${data.last_name}, ${data.email}, ${Number(data.grade)}, ${data.guardian_name},
         ${data.guardian_email}, ${data.guardian_phone || null}, ${data.experience}, ${data.team},
         ${data.teammates || null}, ${data.shirt}, ${data.dietary || null}, ${data.guardian_knows})
      on conflict ((lower(email))) do nothing
      returning id`;
    if (!rows.length) return reply(409, { error: 'duplicate' });
    return reply(201, { ok: true });
  } catch (e) {
    console.error('register failed', e);
    return reply(500, { error: 'server' });
  }
}
