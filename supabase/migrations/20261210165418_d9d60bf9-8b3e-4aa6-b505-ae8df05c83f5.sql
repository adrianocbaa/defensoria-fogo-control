-- Regra única de TETO por item da medição (espelha src/lib/medicaoSaldo.ts).
CREATE OR REPLACE FUNCTION public.medicao_items_validar_teto()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_tol_qtd   constant numeric := 0.000001; -- apenas ponto flutuante
  c_tol_valor constant numeric := 0.005;    -- meio centavo
  v_obra uuid; v_seq integer; v_code text;
  v_n integer; v_qtd_base numeric; v_total_base numeric; v_origem text; v_al boolean; v_und text;
  v_new_qtd numeric; v_old_qtd numeric; v_new_total numeric; v_old_total numeric;
  v_chk_qtd boolean; v_chk_total boolean; v_tem_anterior boolean := false;
  v_lim integer; v_ad_qtd numeric; v_ad_total numeric; v_ad_n integer;
  v_teto_qtd numeric; v_teto_total numeric; v_acum_qtd numeric; v_acum_total numeric;
BEGIN
  v_code := btrim(COALESCE(NEW.item_code, ''));
  IF v_code = '' OR NEW.medicao_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Contribuição da linha: o maior entre o valor digitado e o congelado.
  v_new_qtd   := GREATEST(COALESCE(NEW.qtd, 0), COALESCE(NEW.qtd_congelado, NEW.qtd, 0));
  v_new_total := round(GREATEST(COALESCE(NEW.total, 0), COALESCE(NEW.total_congelado, NEW.total, 0)), 2);

  IF TG_OP = 'UPDATE' AND OLD.medicao_id = NEW.medicao_id AND btrim(COALESCE(OLD.item_code, '')) = v_code THEN
    v_tem_anterior := true;
    v_old_qtd   := GREATEST(COALESCE(OLD.qtd, 0), COALESCE(OLD.qtd_congelado, OLD.qtd, 0));
    v_old_total := round(GREATEST(COALESCE(OLD.total, 0), COALESCE(OLD.total_congelado, OLD.total, 0)), 2);
  ELSE
    -- INSERT (inclusive o INSERT de um upsert): compara com a linha já gravada, se houver.
    SELECT GREATEST(COALESCE(mi.qtd, 0), COALESCE(mi.qtd_congelado, mi.qtd, 0)),
           round(GREATEST(COALESCE(mi.total, 0), COALESCE(mi.total_congelado, mi.total, 0)), 2)
      INTO v_old_qtd, v_old_total
      FROM public.medicao_items mi
     WHERE mi.medicao_id = NEW.medicao_id AND btrim(mi.item_code) = v_code
     LIMIT 1;
    v_tem_anterior := FOUND;
  END IF;

  IF v_tem_anterior THEN
    v_chk_qtd   := v_new_qtd   > v_old_qtd   + c_tol_qtd;
    v_chk_total := v_new_total > v_old_total + c_tol_valor;
  ELSE
    v_chk_qtd   := v_new_qtd   > c_tol_qtd;
    v_chk_total := v_new_total > c_tol_valor;
  END IF;

  -- Só valida quando o lançamento AUMENTA: reduções, estornos, congelamento e
  -- reabertura nunca são barrados (dados históricos podem ser corrigidos).
  IF NOT (v_chk_qtd OR v_chk_total) THEN
    RETURN NEW;
  END IF;

  SELECT s.obra_id, s.sequencia INTO v_obra, v_seq
    FROM public.medicao_sessions s WHERE s.id = NEW.medicao_id;
  IF NOT FOUND THEN
    RETURN NEW; -- medição do modelo antigo
  END IF;

  SELECT count(*), max(oi.quantidade), max(oi.total_contrato), max(COALESCE(oi.origem, 'contratual')),
         bool_or(COALESCE(oi.eh_administracao_local, false)), max(oi.unidade)
    INTO v_n, v_qtd_base, v_total_base, v_origem, v_al, v_und
    FROM public.orcamento_items oi
   WHERE oi.obra_id = v_obra AND btrim(oi.item) = v_code;

  -- Fora da planilha, código duplicado, Administração Local ou macro: regra própria.
  IF v_n <> 1 OR v_al THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.orcamento_items c
              WHERE c.obra_id = v_obra AND left(btrim(c.item), length(v_code) + 1) = v_code || '.') THEN
    RETURN NEW;
  END IF;

  -- Confere na sequência da própria medição e no total da obra.
  FOREACH v_lim IN ARRAY ARRAY[v_seq, 2147483647] LOOP
    SELECT COALESCE(sum(ai.qtd), 0), COALESCE(sum(ai.total), 0), count(*)
      INTO v_ad_qtd, v_ad_total, v_ad_n
      FROM public.aditivo_items ai
      JOIN public.aditivo_sessions a ON a.id = ai.aditivo_id
     WHERE a.obra_id = v_obra AND a.status = 'bloqueada'
       AND COALESCE(a.sequencia, 0) <= v_lim
       AND btrim(ai.item_code) = v_code;

    IF v_origem = 'extracontratual' THEN
      -- Quantidade já vem do aditivo na planilha; valor vem só dos aditivos.
      v_teto_qtd   := COALESCE(v_qtd_base, 0);
      v_teto_total := CASE WHEN v_ad_n > 0 THEN v_ad_total ELSE COALESCE(v_total_base, 0) END;
    ELSE
      v_teto_qtd   := COALESCE(v_qtd_base, 0) + v_ad_qtd;
      v_teto_total := COALESCE(v_total_base, 0) + v_ad_total;
    END IF;
    v_teto_qtd   := GREATEST(v_teto_qtd, 0);
    v_teto_total := round(v_teto_total, 2);

    SELECT COALESCE(sum(COALESCE(mi.qtd_congelado, mi.qtd, 0)), 0),
           COALESCE(sum(round(COALESCE(mi.total_congelado, mi.total, 0), 2)), 0)
      INTO v_acum_qtd, v_acum_total
      FROM public.medicao_items mi
      JOIN public.medicao_sessions s ON s.id = mi.medicao_id
     WHERE s.obra_id = v_obra AND s.sequencia <= v_lim
       AND btrim(mi.item_code) = v_code
       AND mi.medicao_id <> NEW.medicao_id;

    IF v_chk_qtd AND v_acum_qtd + v_new_qtd > v_teto_qtd + c_tol_qtd THEN
      RAISE EXCEPTION 'Quantidade informada excede o saldo disponível do item %. Saldo: % %.',
        v_code, trim_scale(round(GREATEST(v_teto_qtd - v_acum_qtd, 0), 6)), COALESCE(v_und, '')
        USING ERRCODE = '22023';
    END IF;

    IF v_chk_total AND v_acum_total + v_new_total > v_teto_total + c_tol_valor THEN
      RAISE EXCEPTION 'Valor informado excede o total contratual ajustado do item %. Valor disponível: R$ %.',
        v_code, round(GREATEST(v_teto_total - v_acum_total, 0), 2)
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.medicao_items_validar_teto() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS medicao_items_validar_teto ON public.medicao_items;
CREATE TRIGGER medicao_items_validar_teto
BEFORE INSERT OR UPDATE ON public.medicao_items
FOR EACH ROW EXECUTE FUNCTION public.medicao_items_validar_teto();

-- Importação do RDO: mesmo período nunca entra duas vezes na mesma obra.
CREATE OR REPLACE FUNCTION public.medicao_rdo_imports_bloquear_sobreposicao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.data_fim < NEW.data_inicio THEN
    RAISE EXCEPTION 'Período de importação do RDO inválido.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.medicao_rdo_imports i
     WHERE i.obra_id = NEW.obra_id AND i.id <> NEW.id
       AND i.data_inicio <= NEW.data_fim AND i.data_fim >= NEW.data_inicio
  ) THEN
    RAISE EXCEPTION 'Período já importado do RDO para esta obra.' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.medicao_rdo_imports_bloquear_sobreposicao() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS medicao_rdo_imports_bloquear_sobreposicao ON public.medicao_rdo_imports;
CREATE TRIGGER medicao_rdo_imports_bloquear_sobreposicao
BEFORE INSERT OR UPDATE OF obra_id, data_inicio, data_fim ON public.medicao_rdo_imports
FOR EACH ROW EXECUTE FUNCTION public.medicao_rdo_imports_bloquear_sobreposicao();