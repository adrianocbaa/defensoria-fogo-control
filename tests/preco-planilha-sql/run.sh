#!/usr/bin/env bash
# Teste isolado da gravação de aditivos, sem conexão ao Supabase.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DIR="$(mktemp -d /tmp/precospg.XXXX)"; chmod 777 "$DIR"
PORT="${PRECO_PG_PORT:-54329}"
PGBIN="$(dirname "$(readlink -f "$(command -v postgres)")")"
as_pg() { local b="$1"; shift; if runuser -u nobody -- true 2>/dev/null; then runuser -u nobody -- "$PGBIN/$b" "$@"; else setpriv --reuid=65534 --regid=65534 --clear-groups "$PGBIN/$b" "$@"; fi; }
as_pg initdb -D "$DIR/data" -A trust -U postgres >/dev/null
as_pg pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
trap 'as_pg pg_ctl -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "$DIR" -p "$PORT" -U postgres -d postgres)
"${PSQL[@]}" <<'SQL'
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as 'select null::uuid';
create table aditivo_sessions(id uuid primary key,obra_id uuid,sequencia integer,status text);
create table orcamento_items(obra_id uuid,item text,codigo text,banco text,descricao text,unidade text,quantidade numeric,valor_unitario numeric,valor_unitario_bruto numeric,valor_total numeric,valor_total_sem_desconto numeric,total_contrato numeric,nivel integer,eh_administracao_local boolean,ordem integer,origem text,aditivo_num integer);
create table aditivo_items(aditivo_id uuid,item_code text,qtd numeric,pct numeric,total numeric,valor_unitario numeric,valor_unitario_bruto numeric,user_id uuid,unique(aditivo_id,item_code));
SQL
"${PSQL[@]}" -f "$ROOT"/supabase/migrations/20261211223220_*.sql
"${PSQL[@]}" <<'SQL'
do $$ declare
 ob uuid:=gen_random_uuid(); primeiro uuid:=gen_random_uuid(); segundo uuid:=gen_random_uuid();
 extra jsonb:='[{"item":"21.4.2","quantidade":2.22,"valor_unitario_bruto":166.08,"valor_total":304.64,"valor_total_sem_desconto":368.69,"referencia_planilha":{"estimado":false}}]';
 inicial jsonb:='[{"item_code":"21.4.2","qtd":2.22,"valor_unitario_bruto":166.08,"total":304.64}]';
 novo jsonb:='[{"item_code":"21.4.2","qtd":1.02,"valor_unitario_bruto":166.08,"total":139.97}]';
begin
 insert into aditivo_sessions values(primeiro,ob,3,'aberta'),(segundo,ob,5,'aberta');
 perform importar_itens_aditivo(ob,primeiro,extra,inicial);
 update aditivo_sessions set status='bloqueada' where id=primeiro;
 perform importar_itens_aditivo(ob,segundo,'[]',novo);
 perform importar_itens_aditivo(ob,segundo,'[]',novo);
 begin perform importar_itens_aditivo(ob,primeiro,'[]',novo); raise exception 'Aceitou bloqueado'; exception when no_data_found then null; end;
 begin perform importar_itens_aditivo(gen_random_uuid(),segundo,'[]',inicial); raise exception 'Aceitou outra obra'; exception when no_data_found then null; end;
 begin perform importar_itens_aditivo(ob,segundo,'[]',novo||novo); raise exception 'Aceitou repetição'; exception when unique_violation then null; end;
 assert (select count(*)=1 and min(valor_unitario_bruto)=166.08 and min(total_contrato)=0 from orcamento_items);
 assert (select count(*)=2 and sum(total)=444.61 and sum(qtd)=3.24 from aditivo_items);
 assert (select total=304.64 from aditivo_items where aditivo_id=primeiro);
 assert (select total=139.97 from aditivo_items where aditivo_id=segundo);
end $$;
SQL
echo 'Preço BDI: gravação, reimportação, rollback e histórico OK'
