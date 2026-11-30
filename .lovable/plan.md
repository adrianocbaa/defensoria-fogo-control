# Diagnóstico (somente leitura) — Alta Floresta, RDO 99,96%

Nada foi alterado. Este "plano" apenas registra o diagnóstico; aprovar não executa nenhuma mudança.

## 1) Obra
- id `04b23827-0e3b-4ab9-b7a8-4e594f298e77`
- "Reforma Predial - Pintura e cobertura - Núcleo de Alta Floresta"

## 2–3) Fórmula real (`get_rdo_progress_by_obra`, igual a `get_rdo_progress_batch` do painel)
- Itens folha do orçamento, sem administração local.
- Quantidade ajustada = quantidade + soma dos aditivos bloqueados (extracontratual: só a quantidade).
- Executado = soma de `executado_dia` dos RDOs (tipo planilha). Não filtra pelo status do RDO.
- % do item = min(executado, qtd ajustada) / qtd ajustada.
- Total = média ponderada pela **quantidade** (não pelo valor): Σ min(exec, qtd) / Σ qtd.
- Chamada direta da função foi negada ao usuário de leitura; o resultado foi reproduzido com a mesma fórmula: **99,959276%** (aparece 99,96% no detalhe e 100,0% no painel).

## 4) Itens no denominador
- 42 itens folha, todos com quantidade > 0; soma das quantidades = **4.911,08**.
- 41 itens estão em 100% (executado = quantidade ajustada; nenhum excedente cortado pelo limite).
- 1 item incompleto:

| Item | Descrição | Un. | Orçado | Aditivo | Qtd ajustada | Executado RDO | % | Falta | Peso |
|---|---|---|---|---|---|---|---|---|---|
| 1.3 | TAXA ART/RRT - CREA/CAU | VERBA | 1 | +1 | 2 | 0 | 0% | 2 | 0,0407% |

## 5) Causa dos 0,04%
- Só o item 1.3 (ART/RRT) explica: 2 ÷ 4.911,08 = **0,0407 p.p.**, então 100 − 0,0407 = 99,9593%.
- Ele aparece em 33 RDOs aprovados, sempre com 0 executado.
- Um aditivo bloqueado (20/10/2026) acrescentou +1, então a quantidade passou de 1 para 2.
- **Resposta:** não, nem todos os itens previstos foram lançados nos RDOs. Falta o item administrativo da ART.
- A administração local (2 itens) já fica fora da conta. Não há influência de arredondamento, excedente ou supressão.
- Observação: o peso é por quantidade. Por isso 2 "verbas" pesam igual a 2 m² de pintura.

## 6) RDOs não aprovados / quantitativos ignorados
- 55 RDOs, todos com status **aprovado**. Não há rascunho, reabertura ou reprovação com lançamento.
- Não há atividade com quantidade fora da planilha ou sem vínculo com item.
- Quantidade ignorada pela fórmula: nenhuma.

## Para chegar a 100% (decisão do usuário, não executada)
- Lançar 2 VERBA do item 1.3 em um RDO, se as duas ARTs foram efetivamente recolhidas.
- Ou revisar o aditivo que acrescentou +1 à ART, se ele não for devido.
