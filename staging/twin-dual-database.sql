-- STAGING ONLY: review and test in a disposable database before production.
begin;
alter table public.service_cases add column if not exists twin_dual_enabled boolean not null default false;
create table public.twin_dual_days (
  case_id uuid not null references public.service_cases(id) on delete cascade,
  service_day integer not null check(service_day>0),
  caregiver_1 uuid not null references public.profiles(id),
  caregiver_2 uuid not null references public.profiles(id),
  common_owner smallint not null check(common_owner in (1,2)),
  service_date date,
  finalized_at timestamptz,
  primary key(case_id,service_day),
  check(caregiver_1<>caregiver_2)
);
create table public.twin_dual_entries (
  case_id uuid not null,
  service_day integer not null,
  baby_no smallint not null check(baby_no in (1,2)),
  writer_id uuid not null references public.profiles(id),
  infant jsonb not null check(jsonb_typeof(infant)='object'),
  common_fields jsonb check(common_fields is null or jsonb_typeof(common_fields)='object'),
  notes text not null,
  saved_at timestamptz not null default now(),
  primary key(case_id,service_day,baby_no),
  foreign key(case_id,service_day) references public.twin_dual_days(case_id,service_day) on delete cascade
);
alter table public.twin_dual_days enable row level security;
alter table public.twin_dual_entries enable row level security;
revoke all on public.twin_dual_days,public.twin_dual_entries from public,anon,authenticated;
grant select on public.twin_dual_days,public.twin_dual_entries to authenticated;
-- Caregivers see only their assigned days; entries are own-slot only.
create policy twin_days_read on public.twin_dual_days for select to authenticated using (
  public.is_admin() or (public.is_active_user() and auth.uid() in (caregiver_1,caregiver_2))
);
create policy twin_entries_read on public.twin_dual_entries for select to authenticated using (
  public.is_admin() or (public.is_active_user() and writer_id=auth.uid() and exists (
    select 1 from public.twin_dual_days d where d.case_id=twin_dual_entries.case_id
    and d.service_day=twin_dual_entries.service_day
    and auth.uid()=case when twin_dual_entries.baby_no=1 then d.caregiver_1 else d.caregiver_2 end
  ))
);
-- Existing single-caregiver cases retain their current policies.
create policy twin_second_case_read on public.service_cases for select to authenticated using (
  twin_dual_enabled and public.is_active_user() and exists (
    select 1 from public.twin_dual_days d where d.case_id=service_cases.id and auth.uid() in (d.caregiver_1,d.caregiver_2)
  )
);
-- Block the legacy combined writer and reader for dual cases.
-- Separate RPCs below authorize every operation and serialize per service day.
create policy twin_legacy_select_guard on public.daily_records as restrictive for select to authenticated using (
  public.is_admin() or not exists(select 1 from public.service_cases c where c.id=daily_records.case_id and c.twin_dual_enabled)
);
create policy twin_legacy_insert_guard on public.daily_records as restrictive for insert to authenticated with check (
  public.is_admin() or not exists(select 1 from public.service_cases c where c.id=daily_records.case_id and c.twin_dual_enabled)
);
create policy twin_legacy_update_guard on public.daily_records as restrictive for update to authenticated using (
  public.is_admin() or not exists(select 1 from public.service_cases c where c.id=daily_records.case_id and c.twin_dual_enabled)
) with check (
  public.is_admin() or not exists(select 1 from public.service_cases c where c.id=daily_records.case_id and c.twin_dual_enabled)
);
create schema if not exists bestmom_twin_private;
revoke all on schema bestmom_twin_private from public,anon;
grant usage on schema bestmom_twin_private to authenticated;
create function bestmom_twin_private.configure(p_case uuid,p_first uuid,p_second uuid)
returns void language plpgsql security definer set search_path='' as $$
declare c public.service_cases%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then raise exception '운영자만 설정할 수 있습니다'; end if;
  select * into strict c from public.service_cases where id=p_case for update;
  if c.status<>'active' or c.baby_count<>2 or c.twin_dual_enabled or p_first is null or p_second is null or p_first=p_second then raise exception '신규 쌍생아 2인 배정만 설정 가능합니다'; end if;
  if exists(select 1 from public.daily_records where case_id=p_case) then raise exception '기존 기록이 있는 서비스는 별도 이관 검토가 필요합니다'; end if;
  if (select count(*) from public.profiles where id in(p_first,p_second) and active and role='caregiver')<>2 then raise exception '활성 관리사 두 명을 지정해주세요'; end if;
  insert into public.twin_dual_days(case_id,service_day,caregiver_1,caregiver_2,common_owner)
    select p_case,n,p_first,p_second,case when n%2=1 then 1 else 2 end from generate_series(1,c.service_days) n;
  update public.service_cases set twin_dual_enabled=true,caregiver_id=p_first where id=p_case;
  insert into public.record_audit(case_id,actor_id,action,details) values(p_case,auth.uid(),'twin_dual_configured',jsonb_build_object('caregiver_1',p_first,'caregiver_2',p_second));
end $$;
create function bestmom_twin_private.reassign(p_case uuid,p_day integer,p_first uuid,p_second uuid,p_owner smallint)
returns void language plpgsql security definer set search_path='' as $$
declare d public.twin_dual_days%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then raise exception '운영자만 변경할 수 있습니다'; end if;
  select * into strict d from public.twin_dual_days where case_id=p_case and service_day=p_day for update;
  if d.finalized_at is not null or exists(select 1 from public.twin_dual_entries where case_id=p_case and service_day=p_day) then raise exception '작성 전 일차만 배정 변경할 수 있습니다'; end if;
  if not exists(select 1 from public.service_cases where id=p_case and status='active' and twin_dual_enabled) then raise exception '진행 중인 서비스만 변경할 수 있습니다'; end if;
  if p_first is null or p_second is null or p_first=p_second or p_owner is null or p_owner not in (1,2) or (select count(*) from public.profiles where id in(p_first,p_second) and active and role='caregiver')<>2 then raise exception '배정 정보를 확인해주세요'; end if;
  update public.twin_dual_days set caregiver_1=p_first,caregiver_2=p_second,common_owner=p_owner where case_id=p_case and service_day=p_day;
  insert into public.record_audit(case_id,actor_id,action,details) values(p_case,auth.uid(),'twin_dual_reassigned',jsonb_build_object('day',p_day,'previous_1',d.caregiver_1,'previous_2',d.caregiver_2,'new_1',p_first,'new_2',p_second,'common_owner',p_owner));
end $$;
create function bestmom_twin_private.save_entry(p_case uuid,p_day integer,p_date date,p_baby smallint,p_infant jsonb,p_common jsonb,p_notes text)
returns void language plpgsql security definer set search_path='' as $$
declare d public.twin_dual_days%rowtype;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception '접근 권한이 없습니다'; end if;
  select * into strict d from public.twin_dual_days where case_id=p_case and service_day=p_day for update;
  if p_baby is null or p_baby not in(1,2) or auth.uid()<>case when p_baby=1 then d.caregiver_1 else d.caregiver_2 end then raise exception '담당 아기만 작성할 수 있습니다'; end if;
  if d.finalized_at is not null or not exists(select 1 from public.service_cases where id=p_case and status='active' and twin_dual_enabled) then raise exception '수정할 수 없는 기록입니다'; end if;
  if p_date is null or (d.service_date is not null and d.service_date<>p_date) then raise exception '두 관리사의 제공일자가 일치해야 합니다'; end if;
  if p_infant is null or jsonb_typeof(p_infant)<>'object' or not (p_infant ?& array['baby_temp','sleep_status','breastfeed_count','formula_count','formula_ml','stool_status','bath_cord_status']) then raise exception '신생아 기록을 확인해주세요'; end if;
  if p_baby=d.common_owner and (p_common is null or jsonb_typeof(p_common)<>'object' or not(p_common ?& array['incision_status','breast_status','urination_bowel_status','sitz_bath','meal_count','snack_count','other_service'])) then raise exception '오늘 공통 기록도 작성해주세요'; end if;
  if p_baby<>d.common_owner and p_common is not null then raise exception '공통 기록 담당 일차가 아닙니다'; end if;
  if p_notes is null or length(trim(p_notes))=0 then raise exception '특이사항을 입력해주세요'; end if;
  if p_common is not null and (coalesce((p_common->>'meal_count')::int,-1) not between 0 and 3 or coalesce((p_common->>'snack_count')::int,-1) not between 0 and 1) then raise exception '식사 및 간식 횟수를 확인해주세요'; end if;
  update public.twin_dual_days set service_date=p_date where case_id=p_case and service_day=p_day;
  insert into public.twin_dual_entries(case_id,service_day,baby_no,writer_id,infant,common_fields,notes)
    values(p_case,p_day,p_baby,auth.uid(),p_infant,p_common,trim(p_notes))
    on conflict(case_id,service_day,baby_no) do update set infant=excluded.infant,common_fields=excluded.common_fields,notes=excluded.notes,saved_at=now()
    where public.twin_dual_entries.writer_id=auth.uid();
  if not found then raise exception '다른 관리사가 작성한 기록은 수정할 수 없습니다'; end if;
  insert into public.record_audit(case_id,actor_id,action,details) values(p_case,auth.uid(),'twin_dual_entry_saved',jsonb_build_object('day',p_day,'baby',p_baby));
end $$;
-- Review is deliberately separate from editing: both entries must exist.
create function bestmom_twin_private.review_day(p_case uuid,p_day integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.twin_dual_days%rowtype; result jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception '접근 권한이 없습니다'; end if;
  select * into strict d from public.twin_dual_days where case_id=p_case and service_day=p_day;
  if not(public.is_admin() or auth.uid() in(d.caregiver_1,d.caregiver_2)) then raise exception '접근 권한이 없습니다'; end if;
  if (select count(*) from public.twin_dual_entries where case_id=p_case and service_day=p_day)<>2 then return jsonb_build_object('ready',false); end if;
  select jsonb_agg(jsonb_build_object('baby_no',e.baby_no,'infant',e.infant,'common_fields',e.common_fields,'notes',e.notes,'writer_name',p.full_name,'saved_at',e.saved_at) order by e.baby_no) into result
    from public.twin_dual_entries e join public.profiles p on p.id=e.writer_id where e.case_id=p_case and e.service_day=p_day;
  return jsonb_build_object('ready',true,'entries',result,'service_date',d.service_date,'finalized_at',d.finalized_at);
end $$;
-- Materialize only after both submitted records have been reviewed and actually signed.
create function bestmom_twin_private.finalize_day(p_case uuid,p_day integer,p_signature text,p_agent text,p_review jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare d public.twin_dual_days%rowtype; a public.twin_dual_entries%rowtype; b public.twin_dual_entries%rowtype; c jsonb; rid uuid; reviewer jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception '접근 권한이 없습니다'; end if;
  select * into strict d from public.twin_dual_days where case_id=p_case and service_day=p_day for update;
  if not(public.is_admin() or auth.uid() in(d.caregiver_1,d.caregiver_2)) or d.finalized_at is not null or not exists(select 1 from public.service_cases where id=p_case and status='active' and twin_dual_enabled) then raise exception '서명 권한 또는 기록 상태를 확인해주세요'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or length(p_signature)<100 or length(p_signature)>2000000 then raise exception '산모님 서명을 확인해주세요'; end if;
  reviewer:=bestmom_twin_private.review_day(p_case,p_day);
  if reviewer->>'ready'<>'true' or p_review is distinct from reviewer then raise exception '기록이 변경되었습니다. 다시 확인하고 서명해주세요'; end if;
  select * into strict a from public.twin_dual_entries where case_id=p_case and service_day=p_day and baby_no=1;
  select * into strict b from public.twin_dual_entries where case_id=p_case and service_day=p_day and baby_no=2;
  c:=case when d.common_owner=1 then a.common_fields else b.common_fields end;
  if c is null then raise exception '공통 기록이 없습니다'; end if;
  insert into public.daily_records(case_id,service_day,service_date,incision_status,breast_status,urination_bowel_status,sitz_bath,meal_count,snack_count,baby_temp,sleep_status,breastfeed_count,formula_count,formula_ml,stool_status,bath_cord_status,other_service,notes,twin_baby2,signature_data,signed_at,signed_user_agent,caregiver_completed_at,locked,created_by)
  values(p_case,p_day,d.service_date,array(select jsonb_array_elements_text(c->'incision_status')),array(select jsonb_array_elements_text(c->'breast_status')),array(select jsonb_array_elements_text(c->'urination_bowel_status')),c->>'sitz_bath',(c->>'meal_count')::int,(c->>'snack_count')::int,(a.infant->>'baby_temp')::numeric,a.infant->>'sleep_status',(a.infant->>'breastfeed_count')::int,(a.infant->>'formula_count')::int,(a.infant->>'formula_ml')::int,a.infant->>'stool_status',a.infant->>'bath_cord_status',c->>'other_service','신생아①: '||a.notes||E'\n신생아②: '||b.notes,b.infant,p_signature,now(),left(p_agent,1000),now(),true,a.writer_id) returning id into rid;
  update public.twin_dual_days set finalized_at=now() where case_id=p_case and service_day=p_day;
  insert into public.record_audit(record_id,case_id,actor_id,action,details) values(rid,p_case,auth.uid(),'twin_dual_signed',jsonb_build_object('day',p_day,'writer_1',a.writer_id,'writer_2',b.writer_id,'common_owner',d.common_owner));
end $$;
revoke all on all functions in schema bestmom_twin_private from public,anon;
grant execute on all functions in schema bestmom_twin_private to authenticated;
-- Public wrappers execute with caller privileges; private functions enforce authorization.
create function public.twin_dual_configure(p_case uuid,p_first uuid,p_second uuid) returns void language sql security invoker set search_path='' as $$select bestmom_twin_private.configure(p_case,p_first,p_second)$$;
create function public.twin_dual_reassign(p_case uuid,p_day integer,p_first uuid,p_second uuid,p_owner smallint) returns void language sql security invoker set search_path='' as $$select bestmom_twin_private.reassign(p_case,p_day,p_first,p_second,p_owner)$$;
create function public.twin_dual_save(p_case uuid,p_day integer,p_date date,p_baby smallint,p_infant jsonb,p_common jsonb,p_notes text) returns void language sql security invoker set search_path='' as $$select bestmom_twin_private.save_entry(p_case,p_day,p_date,p_baby,p_infant,p_common,p_notes)$$;
create function public.twin_dual_review(p_case uuid,p_day integer) returns jsonb language sql security invoker set search_path='' as $$select bestmom_twin_private.review_day(p_case,p_day)$$;
create function public.twin_dual_finalize(p_case uuid,p_day integer,p_signature text,p_agent text,p_review jsonb) returns void language sql security invoker set search_path='' as $$select bestmom_twin_private.finalize_day(p_case,p_day,p_signature,p_agent,p_review)$$;
revoke all on function public.twin_dual_configure(uuid,uuid,uuid),public.twin_dual_reassign(uuid,integer,uuid,uuid,smallint),public.twin_dual_save(uuid,integer,date,smallint,jsonb,jsonb,text),public.twin_dual_review(uuid,integer),public.twin_dual_finalize(uuid,integer,text,text,jsonb) from public,anon;
grant execute on function public.twin_dual_configure(uuid,uuid,uuid),public.twin_dual_reassign(uuid,integer,uuid,uuid,smallint),public.twin_dual_save(uuid,integer,date,smallint,jsonb,jsonb,text),public.twin_dual_review(uuid,integer),public.twin_dual_finalize(uuid,integer,text,text,jsonb) to authenticated;
commit;
