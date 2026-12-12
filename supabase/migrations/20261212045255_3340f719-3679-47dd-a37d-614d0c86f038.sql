alter table public.dados_mercado add column maps_url text, add column chave_planilha text;
create unique index dados_mercado_planilha_uniq on public.dados_mercado(organization_id,chave_planilha) where chave_planilha is not null;
alter table public.atributos_imobiliarios disable trigger aval_set_org;
insert into public.atributos_imobiliarios(organization_id,codigo,nome,categoria,data_type,modelable,ordem) values(null,'TEM_ESTACIONAMENTO','Possui estacionamento','Ambientes','BOOL',true,14) on conflict do nothing;
alter table public.atributos_imobiliarios enable trigger aval_set_org;
alter table public.laudo_midias add column data_foto date, add column original_path text;
alter table public.avaliacao_amostra_snapshots add column fotos_pesquisa jsonb;
create function public.aval_preservar_fotos() returns trigger language plpgsql security invoker set search_path=public as $$begin
select coalesce(jsonb_agg(to_jsonb(m) order by m.ordem,m.id),'[]'::jsonb) into new.fotos_pesquisa from public.laudo_midias m where m.avaliacao_id=new.avaliacao_id and m.amostra_id=new.amostra_id and m.categoria='AMOSTRA_MERCADO' and m.incluir;
return new; end$$;
revoke all on function public.aval_preservar_fotos() from public,anon;
create trigger aval_preservar_fotos before insert on public.avaliacao_amostra_snapshots for each row execute function public.aval_preservar_fotos();
-- Preserve existing authorization and scope checks, excluding contextual values from legacy cross-assessment copying.
do $$declare s text:=pg_get_functiondef('public.aval_amostras_importar(uuid,uuid,uuid[])'::regprocedure); begin
if strpos(s,'WHERE sv.amostra_id = s.id')=0 then raise exception 'unexpected definition'; end if;
execute replace(s,'WHERE sv.amostra_id = s.id',$q$WHERE concat_ws(' ',sva.nome,sva.codigo,tv.nome,tv.codigo) !~* '(dist[aâ]ncia|f[oó]rum|polo|ctx_)' AND sv.amostra_id = s.id$q$); end$$;
create function public.aval_pesquisa_linha(p_av uuid,p_linha jsonb) returns jsonb language plpgsql security invoker set search_path=public as $$
declare org uuid:=public.user_organization_id(auth.uid()); i uuid:=(p_linha->>'imovel')::uuid; d uuid:=(p_linha->>'dado')::uuid; a uuid; f uuid; h text; avmun text; mun text; area numeric; valor numeric; x record; at public.atributos_imobiliarios%rowtype; changes jsonb:='[]'; repetida boolean:=false; novo boolean:=false;
begin
if org is null or not coalesce(public.aval_is_reader(org) and public.aval_is_technical(auth.uid()),false) then raise exception 'aval:permission_denied'; end if;
if p_av is not null then select municipio_ibge into avmun from public.avaliacoes where id=p_av and organization_id=org and status='ATIVA' and public.aval_can_edit(id,'market.edit'); if not found then raise exception 'aval:permission_denied'; end if; end if;
if jsonb_typeof(p_linha) is distinct from 'object' or octet_length(p_linha::text)>65536 then raise exception 'aval:invalid_value'; end if;
h:=public.aval_hash(p_linha - 'manuais' - 'atributos' - 'imovel' - 'dado');
perform pg_advisory_xact_lock(hashtextextended(org::text||h,0));
if d is null then
select id into d from public.dados_mercado where organization_id=org and chave_planilha=h;
end if;
if d is not null then
select dm.imovel_id,im.municipio_ibge into i,mun from public.dados_mercado dm join public.imoveis im on im.id=dm.imovel_id where dm.organization_id=org and im.organization_id=org and dm.id=d;
if not found or (p_linha->>'imovel')::uuid is not null and (p_linha->>'imovel')::uuid<>i then raise exception 'aval:not_found'; end if;
else
valor:=(p_linha->>'valor_utilizado')::numeric;
if valor is null or valor<=0 or valor<>round(valor,2) or valor::text in ('NaN','Infinity') or coalesce(p_linha->>'maps_url','') !~* '^(https?://[^[:space:]]+|)$' or coalesce(p_linha->>'url_anuncio','') !~* '^(https?://[^[:space:]]+|)$' then raise exception 'aval:invalid_value'; end if;
if i is null then
area:=(p_linha->>'area_construida')::numeric; mun:=p_linha->>'municipio_ibge';
if nullif(trim(p_linha->>'tipo_imovel'),'') is null or mun is null or area<=0 or area<>round(area,2) or (p_linha->>'area_terreno')::numeric<=0 or (p_linha->>'area_terreno')::numeric<>round((p_linha->>'area_terreno')::numeric,2) then raise exception 'aval:invalid_value'; end if;
insert into public.imoveis(tipo_imovel,endereco,numero,complemento,bairro,cep,municipio_ibge,municipio_nome,uf,area_construida,area_terreno,anuncio_url,anuncio_id) values(p_linha->>'tipo_imovel',p_linha->>'endereco',p_linha->>'numero',p_linha->>'complemento',p_linha->>'bairro',p_linha->>'cep',mun,p_linha->>'municipio_nome',p_linha->>'uf',area,(p_linha->>'area_terreno')::numeric,p_linha->>'url_anuncio',p_linha->>'anuncio_id') returning id into i;
for x in select * from jsonb_each_text(p_linha->'atributos') loop
select * into at from public.atributos_imobiliarios where id=x.key::uuid and ativo and (organization_id is null or organization_id=org) and codigo not in ('AREA_CONSTRUIDA','AREA_TERRENO','DISTANCIA_POLO');
if not found or (at.data_type='CATEGORY' and not coalesce(at.opcoes::jsonb ? x.value,false)) or (at.data_type='NUMERIC' and x.value::numeric<0) then raise exception 'aval:invalid_value'; end if;
insert into public.imovel_atributos(imovel_id,atributo_id,valor_numeric,valor_bool,valor_category,valor_status,valor_text,fonte) values(i,at.id,case when at.data_type='NUMERIC' then x.value::numeric end,case when at.data_type='BOOL' then x.value::boolean end,case when at.data_type='CATEGORY' then x.value end,case when at.data_type='STATUS' then x.value end,case when at.data_type='TEXT' then x.value end,'PLANILHA');
end loop;
else select area_construida,municipio_ibge into area,mun from public.imoveis where id=i and organization_id=org; if not found then raise exception 'aval:not_found'; end if; end if;
insert into public.dados_mercado(imovel_id,tipo_negocio,periodicidade,natureza_dado,valor_utilizado,valor_unitario,data_observacao,url_anuncio,anuncio_id,maps_url,chave_planilha) values(i,p_linha->>'tipo_negocio',case when p_linha->>'tipo_negocio'='VENDA' then 'UNICO' else 'MENSAL' end,p_linha->>'natureza_dado',valor,round(valor/nullif(area,0),4),(p_linha->>'data_observacao')::date,p_linha->>'url_anuncio',p_linha->>'anuncio_id',p_linha->>'maps_url',h) returning id into d; novo:=true;
if coalesce(p_linha->>'contato',p_linha->>'telefone') is not null then
insert into public.fontes_mercado(tipo,nome) values('OUTRO',coalesce(p_linha->>'contato','Contato telefônico')) returning id into f;
insert into public.fonte_mercado_contatos(fonte_id,nome,telefone) values(f,p_linha->>'contato',p_linha->>'telefone');
insert into public.dados_mercado_fontes(dado_id,fonte_id,principal) values(d,f,true); end if;
end if;
if p_av is not null then
select id into a from public.avaliacao_amostras where avaliacao_id=p_av and dado_id=d;
if a is null then
insert into public.avaliacao_amostras(avaliacao_id,dado_id,selecionada,habilitada_modelo,origem_territorial,origem_inclusao,motivo_inclusao) values(p_av,d,false,false,public.aval_origem_territorial_padrao(avmun,mun),case when novo then 'CADASTRO_NOVO' else 'BANCO' end,'Planilha de pesquisa') returning id into a;
for x in select * from jsonb_each_text(p_linha->'manuais') loop
if not exists(select from public.avaliacao_variaveis where id=x.key::uuid and avaliacao_id=p_av and ativo and campo_origem is null and atributo_id is null and (tipo_variavel<>'DICOTOMICA' or x.value in ('0','1'))) then raise exception 'aval:invalid_value'; end if;
changes:=changes||jsonb_build_object('entity_type','variavel_valor','entity_id',x.key,'campo','valor','valor',x.value::numeric,'contexto',jsonb_build_object('amostra_id',a)); end loop;
if jsonb_array_length(changes)>0 then perform public.aval_apply_changes(p_av,changes,'Coleta na planilha de pesquisa'); end if;
else repetida:=true; end if;
else repetida:=not novo; end if;
return jsonb_build_object('imovel',i,'dado',d,'amostra',a,'repetida',repetida,'novo',novo);
end$$;
revoke all on function public.aval_pesquisa_linha(uuid,jsonb) from public,anon;
grant execute on function public.aval_pesquisa_linha(uuid,jsonb) to authenticated;