-- A transaction of its own, so that nobody has to wait for it: the triggers of the last file are already there.
-- Whoever changes a number in the meantime has written the newer one, and that one stays.
insert into customer_phone (branch_id, customer_id, place, number)
select branch_id, id, 1, phone from customer where phone <> ''
on conflict (customer_id, place) do nothing;
