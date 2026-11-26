-- Run once on a new server, by the server's own account ("postgres").
-- The Docker file and CI use this file. scripts/db-local.sh does the same thing itself.
--
-- "hq" is what the code connects as. It owns the database "hq" and may create databases
-- (for tests) and roles (the migrations need that). It is otherwise a plain account:
-- not a superuser, and row policies apply to it.
-- The password is for a local or throwaway database only. It is not a secret.

create role hq login createdb createrole password 'hq';
create database hq owner hq;
