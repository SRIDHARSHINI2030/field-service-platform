-- The last of the three releases, see 015. No running version uses the column any more. If a number was only there
-- and not in the table, this stops and changes nothing.
do $$
begin
  if exists (select from customer c left join customer_phone p on p.customer_id = c.id and p.place = 1
             where c.phone <> '' and p.number is distinct from c.phone) then
    raise exception 'the column holds numbers that the table does not have';
  end if;
end $$;

drop trigger phone_to_table on customer;
drop trigger phone_to_column on customer_phone;
drop function app.phone_to_table(), app.phone_to_column();
alter table customer drop column phone;
