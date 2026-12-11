alter table public.orcamento_items add column if not exists referencia_planilha jsonb;
alter table public.aditivo_items add column if not exists referencia_planilha jsonb;
create or replace function public.importar_itens_aditivo(p_obra uuid,p_sessao uuid,p_novos jsonb,p_linhas jsonb) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare seq integer; n integer;
begin
select sequencia into strict seq from public.aditivo_sessions where id=p_sessao and obra_id=p_obra and status='aberta' for update;
if coalesce(jsonb_array_length(p_linhas),0)=0 then raise exception 'Planilha vazia'; end if;
perform pg_advisory_xact_lock(hashtextextended(p_obra::text,0));
if exists(select from jsonb_array_elements(p_novos) j join public.orcamento_items b on b.obra_id=p_obra and trim(b.item)=trim(j->>'item')) then raise exception 'Código já cadastrado. Recarregue a obra.'; end if;
insert into public.orcamento_items(obra_id,item,codigo,banco,descricao,unidade,quantidade,valor_unitario,valor_unitario_bruto,valor_total,valor_total_sem_desconto,total_contrato,nivel,eh_administracao_local,ordem,origem,aditivo_num,referencia_planilha)
select p_obra,trim(r.item),r.codigo,r.banco,r.descricao,r.unidade,r.quantidade,r.valor_unitario,r.valor_unitario_bruto,r.valor_total,r.valor_total_sem_desconto,0,r.nivel,false,r.ordem,'extracontratual',seq,r.referencia_planilha from jsonb_populate_recordset(null::public.orcamento_items,p_novos) r;
select count(*) into n from public.aditivo_items where aditivo_id=p_sessao;
delete from public.aditivo_items where aditivo_id=p_sessao;
if exists(select from public.aditivo_items where aditivo_id=p_sessao) then raise exception 'Substituição não permitida'; end if;
insert into public.aditivo_items(aditivo_id,item_code,qtd,pct,total,valor_unitario,valor_unitario_bruto,referencia_planilha,user_id)
select p_sessao,r.item_code,r.qtd,r.pct,r.total,r.valor_unitario,r.valor_unitario_bruto,r.referencia_planilha,auth.uid() from jsonb_populate_recordset(null::public.aditivo_items,p_linhas) r join public.orcamento_items b on b.obra_id=p_obra and trim(b.item)=r.item_code;
get diagnostics n = row_count;
if n<>jsonb_array_length(p_linhas) then raise exception 'Itens de orçamento inconsistentes'; end if;
end $$;
revoke all on function public.importar_itens_aditivo(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.importar_itens_aditivo(uuid,uuid,jsonb,jsonb) to authenticated;