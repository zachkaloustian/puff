-- Puff · stored outcome statuses (part 1 of the automatic puff system).
--
-- Run this file ON ITS OWN, before 20261123000100_automatic_puffs.sql.
-- Postgres only lets a new enum value be used after the statement that adds it
-- has been committed, so these can't share a run with the code that uses them.

alter type public.participant_status add value if not exists 'puffed';
alter type public.participant_status add value if not exists 'exempt';
