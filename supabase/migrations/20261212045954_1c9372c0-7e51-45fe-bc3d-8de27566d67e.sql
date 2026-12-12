do $$declare s text:=pg_get_functiondef('public.aval_pesquisa_linha(uuid,jsonb)'::regprocedure); begin
if strpos(s,$q$p_linha - 'manuais' - 'atributos' - 'imovel' - 'dado'$q$)=0 then raise exception 'unexpected definition'; end if;
execute replace(s,$q$p_linha - 'manuais' - 'atributos' - 'imovel' - 'dado'$q$,$q$p_linha - 'manuais' - 'dado'$q$); end$$;
create function public.aval_log_pesquisa() returns trigger language plpgsql security definer set search_path=public as $$begin
perform public.aval_audit(null,'dado_mercado',new.id,'PESQUISA_IMPORTADA',jsonb_build_object('imovel_id',new.imovel_id,'chave',new.chave_planilha));return new;end$$;
revoke all on function public.aval_log_pesquisa() from public,anon,authenticated;
create trigger aval_log_pesquisa after insert on public.dados_mercado for each row when (new.chave_planilha is not null) execute function public.aval_log_pesquisa();
create or replace function public.aval_guard_laudo_midias() returns trigger language plpgsql security definer set search_path=public as $$
DECLARE v_org uuid; local_path boolean;
BEGIN
  NEW.updated_at := now();
  SELECT organization_id INTO v_org FROM public.avaliacoes WHERE id = NEW.avaliacao_id;
  IF TG_OP = 'UPDATE' AND NOT public.aval_is_privileged() AND (NEW.storage_path IS DISTINCT FROM OLD.storage_path OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.largura IS DISTINCT FROM OLD.largura OR NEW.altura IS DISTINCT FROM OLD.altura OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
     OR NEW.avaliacao_id IS DISTINCT FROM OLD.avaliacao_id or new.original_path is distinct from old.original_path) THEN
    RAISE EXCEPTION 'aval:protected_field' USING ERRCODE = '42501';
  END IF;
  IF NEW.amostra_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.avaliacao_amostras a WHERE a.id = NEW.amostra_id AND a.avaliacao_id = NEW.avaliacao_id and a.organization_id=v_org) THEN
    RAISE EXCEPTION 'aval:cross_org_reference' USING ERRCODE = '22023';
  END IF;
  IF NEW.categoria = 'AMOSTRA_MERCADO' AND NEW.amostra_id IS NULL THEN RAISE EXCEPTION 'aval:missing_required' USING ERRCODE = '22023'; END IF;
  IF NEW.categoria <> 'AMOSTRA_MERCADO' THEN NEW.amostra_id := NULL; END IF;
  if new.storage_path like '%..%' or new.original_path like '%..%' or (new.original_path is not null and not starts_with(new.original_path,new.storage_path||'.original.')) then raise exception 'aval:invalid_value'; end if;
  local_path:=coalesce(starts_with(new.storage_path,v_org::text||'/avaliacao/'||new.avaliacao_id::text||'/'),false);
  if not local_path then
    if tg_op='UPDATE' and old.amostra_id=new.amostra_id and old.categoria=new.categoria and old.storage_path=new.storage_path then return new; end if;
    if new.categoria<>'AMOSTRA_MERCADO' or not coalesce(public.aval_is_reader(v_org) and public.aval_can_edit(new.avaliacao_id,'report.edit'),false) or not exists(
      select 1 from public.laudo_midias m join public.avaliacao_amostras a on a.id=m.amostra_id join public.dados_mercado d on d.id=a.dado_id
      join public.avaliacao_amostras dest on dest.id=new.amostra_id join public.dados_mercado dd on dd.id=dest.dado_id
      where m.organization_id=v_org and a.organization_id=v_org and d.organization_id=v_org and dd.organization_id=v_org and d.imovel_id=dd.imovel_id and m.categoria='AMOSTRA_MERCADO' and m.incluir
      and m.storage_path=new.storage_path and m.sha256=new.sha256 and m.original_path is not distinct from new.original_path and m.mime_type=new.mime_type and m.largura=new.largura and m.altura=new.altura
      and starts_with(m.storage_path,v_org::text||'/avaliacao/'||m.avaliacao_id::text||'/')) then raise exception 'aval:invalid_value' using errcode='22023'; end if;
  end if;
  RETURN NEW;
END$$;
revoke all on function public.aval_guard_laudo_midias() from public,anon,authenticated;