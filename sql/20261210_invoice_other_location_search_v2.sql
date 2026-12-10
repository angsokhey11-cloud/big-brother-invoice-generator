CREATE OR REPLACE FUNCTION public.bb_sales_search_other_location_customers_v2(p_query text, p_location_code text, p_limit integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
      v_query text:=trim(coalesce(p_query,''));
      v_limit integer:=greatest(1,least(coalesce(p_limit,12),20));
      v_rows jsonb;
    begin
      if auth.uid() is null or not public.bb_is_active_user() or not (public.bb_has_module_access('invoice_generator','view') or public.bb_has_module_access('invoice_generator','create')) then raise exception 'Invoice Generator access denied'; end if;
      if not public.bb_has_location_access(trim(coalesce(p_location_code,''))) then raise exception 'Location access denied'; end if;
      if length(v_query)<2 then return jsonb_build_object('success',true,'customers','[]'::jsonb); end if;

      select coalesce(jsonb_agg(q.row_json order by q.rank_group,q.customer_name,q.customer_id),'[]'::jsonb)
      into v_rows
      from (
        select c.customer_name,c.customer_id,
          case
            when lower(trim(c.customer_id))=lower(v_query) then 0
            when lower(trim(c.customer_name))=lower(v_query) then 1
            when lower(trim(coalesce(c.phone,'')))=lower(v_query) then 2
            when lower(trim(c.customer_id)) like lower(v_query)||'%' then 3
            when lower(trim(c.customer_name)) like lower(v_query)||'%' then 4
            when lower(trim(coalesce(c.phone,''))) like lower(v_query)||'%' then 5
            else 6
          end as rank_group,
          jsonb_build_object(
            'customerId',c.customer_id,
            'name',coalesce(c.customer_name,''),
            'phone',coalesce(c.phone,''),
            'address',coalesce(c.address,''),
            'locationCode',coalesce(c.location_code,''),
            'locationName',coalesce(l.location_name,c.location_code,''),
            'creditTermType',coalesce(c.credit_term_type,'DAYS'),
            'creditTermValue',coalesce(c.credit_term_value,4),
            'googleMapsLink',coalesce(c.google_maps_link,''),
            'latitude',c.latitude,'longitude',c.longitude,
            'deliveryLocationNote',coalesce(c.delivery_location_note,'')
          ) as row_json
        from public.customers c
        left join public.locations l on l.location_code=c.location_code
        where coalesce(c.active,true)=true
          and lower(trim(coalesce(c.location_code,''))) <> lower(trim(p_location_code))
          and nullif(trim(coalesce(c.customer_name,'')),'') is not null
          and (
            c.customer_name ilike '%'||v_query||'%'
            or coalesce(c.phone,'') ilike '%'||v_query||'%'
            or c.customer_id ilike '%'||v_query||'%'
            or coalesce(c.address,'') ilike '%'||v_query||'%'
          )
        order by rank_group,c.customer_name,c.customer_id
        limit v_limit
      ) q;

      return jsonb_build_object('success',true,'customers',v_rows);
    end;
    $function$;
REVOKE ALL ON FUNCTION public.bb_sales_search_other_location_customers_v2(text,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bb_sales_search_other_location_customers_v2(text,text,integer) TO authenticated;
