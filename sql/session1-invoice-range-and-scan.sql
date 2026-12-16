-- Read-only endpoints for desktop invoice range and personal pending scanner.
-- No changes to invoice, payment, stock, or archive records.
begin;
create or replace function public.bb_invoice_range_used_v2(p_batch_id text,p_start bigint,p_end bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.bb_is_active_user() or not public.bb_has_module_access('invoice_generator','create') then raise exception 'Invoice Generator access denied'; end if;
 if p_start is null or p_end is null or p_start<1 or p_end<p_start or p_end>9007199254740991 or p_end-p_start>100000 then raise exception 'Invalid invoice range'; end if;
 if not exists(select 1 from jsonb_array_elements(coalesce(public.bb_sales_open_batches()->'batches','[]'::jsonb)) x where x->>'batchId'=p_batch_id) then raise exception 'Batch access denied'; end if;
 return jsonb_build_object('success',true,'used',coalesce((select jsonb_agg(distinct n) from (select substring(i.invoice_no from '[0-9]+$')::numeric n from public.invoices i where coalesce(nullif(i.batch_id,''),i.batch_number)=p_batch_id and i.invoice_no ~ '^INV-[0-9]+$') q where n between p_start and p_end),'[]'::jsonb));
end; $$;
revoke all on function public.bb_invoice_range_used_v2(text,bigint,bigint) from public,anon;
grant execute on function public.bb_invoice_range_used_v2(text,bigint,bigint) to authenticated;

create or replace function public.bb_invoice_workspace_my_list_v2(p_query text default '',p_before timestamptz default null,p_before_id text default '',p_pending boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_rows jsonb; v_edit boolean; v_count int; v_pending bigint;
begin
 if auth.uid() is null or not public.bb_is_active_user() or not public.bb_has_module_access('invoice_generator','view') then raise exception 'Invoice Generator access denied'; end if;
 if length(coalesce(p_query,''))>160 then raise exception 'Search query too long'; end if;
 v_edit:=public.bb_has_module_access('invoice_history','view') and public.bb_has_module_access('invoice_history','edit');
 -- Match the current scanner eligibility (positive outstanding, no original file).
 -- Explicitly exclude fully reversed/cancelled documents from the personal queue.
 with personal as materialized (
 select m.created_at,m.invoice_id,i.invoice_no,i.invoice_date,i.customer_name_snapshot,i.customer_id,i.location_code,i.batch_id,i.currency,i.grand_total,i.outstanding,i.payment_method,
 (i.outstanding>0 and lower(trim(coalesce(i.payment_method,''))) in ('credit','partially paid in cash','partially paid in bank') and lower(trim(coalesce(i.status,''))) not in ('reversed','cancelled','canceled') and not exists(select 1 from public.bb_real_invoice_files f where f.invoice_id=i.invoice_id)) as pending
 from private.bb_invoice_workspace_creators_v1 m join public.invoices i using(invoice_id)
 where m.creator_user_id=auth.uid() and public.bb_has_location_access(i.location_code)
 ), found as (
 select created_at,invoice_id,jsonb_build_object('invoiceId',invoice_id,'invoiceNo',invoice_no,'invoiceDate',invoice_date,'createdAt',created_at,'customer',customer_name_snapshot,'customerId',customer_id,'locationCode',location_code,'batchId',batch_id,'currency',currency,'grandTotal',grand_total,'outstanding',outstanding,'paymentMethod',payment_method,'canEdit',v_edit,'pendingScan',pending) row_json
 from personal
 where (not p_pending or pending)
 and (coalesce(trim(p_query),'')='' or position(lower(trim(p_query)) in lower(coalesce(invoice_no,'')))>0 or position(lower(trim(p_query)) in lower(coalesce(customer_name_snapshot,'')))>0)
 and (p_before is null or (created_at,invoice_id)<(p_before,coalesce(p_before_id,'')))
 order by created_at desc,invoice_id desc limit 31
 ), numbered as (select *,row_number() over(order by created_at desc,invoice_id desc) rn from found)
 select coalesce(jsonb_agg(row_json order by rn) filter(where rn<=30),'[]'::jsonb),count(*),(select count(*) from personal where pending)
 into v_rows,v_count,v_pending from numbered;
 return jsonb_build_object('success',true,'invoices',v_rows,'hasMore',v_count>30,'canEdit',v_edit,'pendingCount',v_pending);
end; $$;
revoke all on function public.bb_invoice_workspace_my_list_v2(text,timestamptz,text,boolean) from public,anon;
grant execute on function public.bb_invoice_workspace_my_list_v2(text,timestamptz,text,boolean) to authenticated;
commit;
