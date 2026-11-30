CREATE OR REPLACE FUNCTION public.get_rdo_progress_batch(p_obra_ids uuid[])
RETURNS TABLE(obra_id uuid, progress numeric) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  p_obra_ids := ARRAY(SELECT x FROM unnest(p_obra_ids) x WHERE public._rdo_progress_allowed(x));
  RETURN QUERY
  WITH aditivo_ajustes AS (
    SELECT s.obra_id, ai.item_code, SUM(ai.qtd) AS ajuste
    FROM aditivo_items ai JOIN aditivo_sessions s ON s.id = ai.aditivo_id
    WHERE s.obra_id = ANY(p_obra_ids) AND s.status = 'bloqueada'
    GROUP BY s.obra_id, ai.item_code
  ),
  orcamento AS (
    SELECT h.obra_id, h.id,
      CASE WHEN h.origem = 'extracontratual' THEN GREATEST(0, h.quantidade)
           ELSE GREATEST(0, h.quantidade + COALESCE(a.ajuste, 0)) END AS quantidade_ajustada
    FROM orcamento_items h
    LEFT JOIN aditivo_ajustes a ON a.obra_id = h.obra_id AND TRIM(a.item_code) = h.item
    WHERE h.obra_id = ANY(p_obra_ids)
      AND public.orcamento_item_rdo_elegivel(h.obra_id, h.item, h.eh_administracao_local)
      AND NOT EXISTS (SELECT 1 FROM orcamento_items child WHERE child.obra_id = h.obra_id AND child.item LIKE h.item || '.%')
  ),
  executado AS (
    SELECT r.obra_id, r.orcamento_item_id, SUM(r.executado_dia) AS total_executado
    FROM rdo_activities r
    WHERE r.obra_id = ANY(p_obra_ids) AND r.orcamento_item_id IS NOT NULL AND r.tipo = 'planilha'
    GROUP BY r.obra_id, r.orcamento_item_id
  )
  SELECT o.obra_id,
    ROUND(COALESCE(SUM(LEAST(COALESCE(e.total_executado, 0), o.quantidade_ajustada))::numeric / NULLIF(SUM(o.quantidade_ajustada), 0)::numeric * 100, 0), 6)
  FROM orcamento o
  LEFT JOIN executado e ON e.orcamento_item_id = o.id AND e.obra_id = o.obra_id
  WHERE o.quantidade_ajustada > 0
  GROUP BY o.obra_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_rdo_progress_by_obra(p_obra_id uuid)
RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  WITH obra_publica AS (
    SELECT id FROM public.obras WHERE id = p_obra_id AND is_demo IS NOT TRUE
  ),
  aditivo_ajustes AS (
    SELECT ai.item_code, SUM(ai.qtd) AS ajuste
    FROM public.aditivo_items ai
    JOIN public.aditivo_sessions s ON s.id = ai.aditivo_id
    JOIN obra_publica op ON op.id = s.obra_id
    WHERE s.status = 'bloqueada'
    GROUP BY ai.item_code
  ),
  orcamento AS (
    SELECT h.id,
      CASE WHEN h.origem = 'extracontratual' THEN GREATEST(0, h.quantidade)
           ELSE GREATEST(0, h.quantidade + COALESCE(a.ajuste, 0)) END AS quantidade_ajustada
    FROM public.orcamento_items h
    JOIN obra_publica op ON op.id = h.obra_id
    LEFT JOIN aditivo_ajustes a ON TRIM(a.item_code) = h.item
    WHERE public.orcamento_item_rdo_elegivel(h.obra_id, h.item, h.eh_administracao_local)
      AND NOT EXISTS (SELECT 1 FROM public.orcamento_items child WHERE child.obra_id = h.obra_id AND child.item LIKE h.item || '.%')
  ),
  executado AS (
    SELECT r.orcamento_item_id, SUM(r.executado_dia) AS total_executado
    FROM public.rdo_activities r
    JOIN obra_publica op ON op.id = r.obra_id
    WHERE r.orcamento_item_id IS NOT NULL AND r.tipo = 'planilha'
    GROUP BY r.orcamento_item_id
  )
  SELECT CASE WHEN EXISTS (SELECT 1 FROM obra_publica) THEN
    ROUND(COALESCE((SELECT SUM(LEAST(COALESCE(e.total_executado, 0), o.quantidade_ajustada))::numeric
      / NULLIF(SUM(o.quantidade_ajustada), 0)::numeric * 100
      FROM orcamento o LEFT JOIN executado e ON e.orcamento_item_id = o.id
      WHERE o.quantidade_ajustada > 0), 0), 6)
  ELSE NULL END;
$function$;