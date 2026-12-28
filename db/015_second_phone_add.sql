-- Customers get a second phone number. The numbers move out of a column into a table of their own, so that the
-- search has one place to look and a third number would need no change like this one.
--
-- A new version of the website is released step by step, and for some minutes it works side by side with the
-- old one. So the move takes three releases:
--   1. This file and the next add the table and fill it. The website goes on using the column, but it already
--      takes a second number, because the form of the next version may send one to it.
--   2. The website uses the table.
--   3. The column goes.
-- Until then two triggers keep the column and the first number in the table the same, whoever writes. Everybody
-- writes to the customer first and to the numbers afterwards, so that two people never wait for each other.

create table customer_phone (
  branch_id   smallint not null,
  customer_id bigint not null,
  place       smallint not null check (place between 1 and 2),
  number      text not null check (number <> ''),
  primary key (customer_id, place),
  foreign key (branch_id, customer_id) references customer (branch_id, id)
);

alter table customer_phone enable row level security;
create policy owner_all_branches on customer_phone for select to fsp_owner
  using (branch_id = any ((select app.branches_as('owner'))::smallint[]));
create policy dispatcher_own_branch on customer_phone for all to fsp_dispatcher
  using (branch_id = any ((select app.branches_as('dispatcher'))::smallint[]))
  with check (branch_id = any ((select app.branches_as('dispatcher'))::smallint[]));
create policy technician_reads on customer_phone for select to fsp_technician
  using (exists (select from customer c where c.id = customer_phone.customer_id));
create policy customer_reads on customer_phone for select to fsp_customer
  using (customer_id = (select app.my_customer()));
grant select on customer_phone to fsp_owner, fsp_dispatcher, fsp_technician, fsp_customer;
grant insert (branch_id, customer_id, place, number), update (number), delete on customer_phone to fsp_dispatcher;

-- The next version adds a customer without filling in the column.
alter table customer alter column phone set default '';

create function app.phone_to_table() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp
as $$
begin
  insert into customer_phone (branch_id, customer_id, place, number) values (new.branch_id, new.id, 1, new.phone)
  on conflict (customer_id, place) do update set number = excluded.number where customer_phone.number <> excluded.number;
  return null;
end $$;

create function app.phone_to_column() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp
as $$
begin
  update customer set phone = new.number where id = new.customer_id and phone <> new.number;
  return null;
end $$;

create trigger phone_to_table after insert or update of phone on customer
  for each row when (new.phone <> '') execute function app.phone_to_table();
create trigger phone_to_column after insert or update of number on customer_phone
  for each row when (new.place = 1) execute function app.phone_to_column();
