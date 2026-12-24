-- Visitor reports from the "Spotted a mistake?" button (src/report.js). Anyone may add a row; nobody may read through the public key.
create table public.campus_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) between 3 and 1000),
  author text check (char_length(author) <= 80),
  place text check (char_length(place) <= 80),
  x real, z real, yaw real
);
alter table public.campus_reports enable row level security;
revoke all on public.campus_reports from anon, authenticated;
grant insert (message, author, place, x, z, yaw) on public.campus_reports to anon;
create policy "anyone can report" on public.campus_reports for insert to anon with check (true);
