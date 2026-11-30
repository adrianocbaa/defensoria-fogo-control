# Diagnóstico (somente leitura): bloqueio "ADMINISTRAÇÃO" x progresso físico do RDO

Nada foi alterado. Aprovar este plano autoriza apenas a correção recomendada no fim. Ela só será implementada depois da sua aprovação.

## 1) Origem da mensagem
- **Banco:** função `public.rdo_block_administracao()`, chamada pelo trigger `rdo_block_administracao_trigger` (BEFORE INSERT OR UPDATE em `rdo_activities`). Ela foi criada nas migrations de 27/02 e 01/10/2026.
- **Tela:** `src/components/rdo/steps/PlanilhaTreeView.tsx` (`hasAdministracaoAncestor`). A tela bloqueia o campo **só para Contratada**. O banco, porém, recusa qualquer valor maior que 0 para todos os perfis, inclusive o Fiscal.

## 2) Como o sistema decide que um item está "sob ADMINISTRAÇÃO"
- **Banco:** decide pelo código hierárquico e pelo nome. Se o próprio item ou qualquer item acima dele (ex.: 1.3 → 1, 1.3) tem descrição exatamente igual a "administracao" (sem acento e sem diferenciar maiúsculas), o lançamento é recusado. Só lançamentos de planilha com `executado_dia > 0` são verificados.
- **Tela:** verifica se algum macro acima do item tem descrição que *contém* "administração".
- **A flag `eh_administracao_local` não é usada** nesse bloqueio.

## 3) Item 1.3 em Alta Floresta
- O macro 1 se chama "ADMINISTRAÇÃO". Abaixo dele estão:
  - 1.1 Engenheiro: administração local = sim
  - 1.2 Encarregado: administração local = sim
  - **1.3 TAXA ART/RRT: administração local = não**
- Como o item 1.3 fica abaixo do macro "ADMINISTRAÇÃO", o banco recusa qualquer execução. Isso explica os 33 RDOs com 0.

## 4) Inconsistência com `get_rdo_progress_by_obra`
- O progresso exclui somente os itens com `eh_administracao_local = true`. O bloqueio usa o nome do item acima.
- O item 1.3 **não pode ser executado, mas entra no denominador**: quantidade ajustada 2 em 4.911,08. Por isso a obra nunca passa de 99,9593%.
- Itens 1.1 e 1.2: estão bloqueados e também ficam fora da conta, sem efeito no progresso.

## 5) Outros itens afetados (todas as obras)
- 40 itens folha abaixo de um macro "ADMINISTRAÇÃO", em 15 obras.
- 15 têm a flag ligada e ficam fora da conta.
- **25 entram no denominador, mas não podem receber execução**. Todas essas obras têm um teto abaixo de 100%.
- 3 desses 25 têm execução antiga, lançada antes do bloqueio.

## 6) Recomendação
**Opção (a):** usar uma única regra para "pode ser executado no RDO" e aplicá-la tanto ao bloqueio quanto ao progresso. Assim, ficam fora do avanço físico os itens abaixo de "ADMINISTRAÇÃO" e os itens com a flag de administração local.
- **Motivo:** ART, taxas e equipe não são serviços físicos medidos pelo RDO. Com a regra única, o avanço físico chega a 100% quando todos os serviços medíveis terminam.
- Isso respeita a decisão já registrada de manter Administração bloqueada no RDO (06/10/2026).
- **Por que não as outras:**
  - (b) reabre lançamentos que hoje estão bloqueados e mistura taxa com avanço físico.
  - (c) pode vir depois, se quiserem acompanhar a ART em outro lugar, mas não deve pesar no avanço físico.
- **Efeito esperado:** Alta Floresta fica com 100,00%. As outras 14 obras afetadas podem subir um pouco. Medição e valores financeiros não mudam.
- Não alterar `eh_administracao_local` em massa, conforme a regra do projeto.

## Detalhes técnicos (se aprovado)
- Criar uma função SQL única `orcamento_item_sob_administracao(obra, item)` com a mesma regra do trigger, por código e item acima.
- Em `get_rdo_progress_by_obra` e `get_rdo_progress_batch`, excluir do cálculo os itens em que essa função seja verdadeira, além de `eh_administracao_local`. Manter a verificação `_rdo_progress_allowed` e verificar a RPC pública SECURITY INVOKER, se ela usar a mesma fórmula.
- Fazer o trigger usar a mesma função, sem mudar o comportamento.
- Corrigir a tela para usar comparação exata, igual ao banco, e deixar claro que o bloqueio vale para todos os perfis.
- Teste: Alta Floresta = 100%. Uma obra sem itens de Administração deve manter o valor de hoje.
