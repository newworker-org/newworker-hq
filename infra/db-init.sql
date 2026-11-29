-- Run once on a new server, by the server's own account ("postgres").
-- The Docker file and CI use this file. scripts/db-local.sh does the same thing itself.
--
-- "hq" is what the code connects as. It owns the database "hq" and may create databases
-- (for tests) and roles (the migrations need that). It is otherwise a plain account:
-- not a superuser, and row policies apply to it.
-- The password is for a local or throwaway database only. It is not a secret.

create role hq login createdb createrole password 'hq';
create database hq owner hq;

-- pgvector (migration 0009). It is not a trusted extension, so "hq" cannot create it: the server's own account
-- does, in the database "hq" and in template1, so that every database made later (the tests make their own) has it.
-- The image has to hold pgvector: infra/docker-compose.yml and .github/workflows/ci.yml use pgvector/pgvector:pg16.
\connect template1
create extension if not exists vector;
\connect hq
create extension if not exists vector;
